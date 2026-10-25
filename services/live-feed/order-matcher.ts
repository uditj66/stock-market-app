import type { SupabaseClient } from "@supabase/supabase-js"
import { normalizeQuotes, type Quote } from "../../lib/stox/domain"
import { isCurrentQuote } from "../../lib/stox/quote-freshness"
import { provider, AppError } from "../../lib/stox/data-provider"
import { marketSession } from "../../lib/stox/market-data"

type Pending = {
  id: string
  instrument_key: string
  side: "buy" | "sell"
  limit_price_paise: number
  created_at: string
  match_after_at?: string
}
type Session = { status: string; asOf: string } | null
type Dependencies = {
  session: (exchange: "NSE" | "BSE") => Promise<Session>
  fallback: (keys: string[]) => Promise<Record<string, Quote>>
}

/** Runs independently of browser clients. PostgreSQL arbitrates every fill/cancel race. */
export class OrderMatcher {
  keys: string[] = []
  health = {
    state: "starting",
    pending: 0,
    lastDiscovery: 0,
    lastMatch: 0,
    failures: 0,
  }
  private pending: Pending[] = []
  private sessions: Record<string, Session> = {}
  private busy = false
  private active = true
  private nextFallback = 0
  private cursor = 0
  private matching = new Set<string>()
  private dependencies: Dependencies

  constructor(
    private db: SupabaseClient,
    private onKeys: () => void,
    dependencies?: Partial<Dependencies>
  ) {
    this.dependencies = {
      session: (exchange) =>
        marketSession(exchange, {
          background: true,
          deadline: Date.now() + 5000,
        }),
      fallback: async (keys) => {
        const raw = await provider(
          `/v2/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(","))}`,
          { background: true, deadline: Date.now() + 5000 }
        )
        return normalizeQuotes(raw.data ?? {})
      },
      ...dependencies,
    }
  }
  stop() {
    this.active = false
  }

  async poll(streamed: Record<string, Quote>) {
    if (this.busy || !this.active) return
    this.busy = true
    try {
      const pending: Pending[] = []
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await this.db
          .from("paper_orders")
          .select(
            "id,instrument_key,side,limit_price_paise,created_at,match_after_at"
          )
          .eq("status", "open")
          .order("created_at")
          .order("id")
          .range(offset, offset + 999)
        if (error) throw error
        pending.push(...((data ?? []) as Pending[]))
        if (!data || data.length < 1000) break
      }
      if (!this.active) return
      this.pending = pending
      this.health.pending = pending.length
      this.health.lastDiscovery = Date.now()
      const keys = [...new Set(pending.map((o) => o.instrument_key))]
      if (keys.join(",") !== this.keys.join(",")) {
        this.keys = keys
        this.onKeys()
      }
      if (!keys.length) {
        this.health.state = "idle"
        return
      }
      const exchanges = [
        ...new Set(
          keys.map((key) =>
            key.startsWith("BSE_") ? ("BSE" as const) : ("NSE" as const)
          )
        ),
      ]
      await Promise.all(
        exchanges.map(async (exchange) => {
          this.sessions[exchange] = await this.dependencies.session(exchange)
        })
      )
      if (!this.active) return
      if (!keys.some((key) => this.openSession(key))) {
        this.health.state = exchanges.some(
          (exchange) => !this.sessions[exchange]
        )
          ? "degraded"
          : "market_closed"
        return
      }
      const failures = this.health.failures
      await this.observe(streamed)
      const missing = keys.filter(
        (key) => this.openSession(key) && !isCurrentQuote(streamed[key])
      )
      this.health.state =
        missing.length ||
        this.health.failures > failures ||
        exchanges.some((exchange) => !this.sessions[exchange])
          ? "degraded"
          : "streaming"
      if (missing.length && Date.now() >= this.nextFallback) {
        // At most 12 background quote requests/minute; rotate overflow fairly.
        this.nextFallback = Date.now() + 5000
        const start = this.cursor % missing.length
        const batch = [
          ...missing.slice(start),
          ...missing.slice(0, start),
        ].slice(0, 100)
        this.cursor = start + batch.length
        const fresh = await this.dependencies.fallback(batch)
        if (this.active) await this.observe(fresh)
      }
    } catch (error) {
      this.health.state = "degraded"
      this.health.failures++
      if (error instanceof AppError && error.rateLimit?.retryAfterMs)
        this.nextFallback = Math.max(
          this.nextFallback,
          Date.now() + error.rateLimit.retryAfterMs
        )
    } finally {
      this.busy = false
    }
  }

  private openSession(key: string) {
    const session = this.sessions[key.startsWith("BSE_") ? "BSE" : "NSE"]
    const age = session ? Date.now() - Date.parse(session.asOf) : Infinity
    return session?.status === "NORMAL_OPEN" && age >= -10000 && age <= 30000
      ? session
      : null
  }

  async observe(quotes: Record<string, Quote>) {
    if (!this.active) return
    // Deduplicate each in-flight order. PostgreSQL serializes account changes
    // across ticks, cancellation requests, and service replicas.
    for (const order of this.pending) {
      if (!this.active) return
      const quote = quotes[order.instrument_key]
      const session = this.openSession(order.instrument_key)
      if (
        !session ||
        !isCurrentQuote(quote) ||
        Date.parse(quote.asOf) <
          Date.parse(order.match_after_at ?? order.created_at)
      )
        continue
      const price = Math.round(quote.price! * 100)
      if (
        (order.side === "buy" && price > order.limit_price_paise) ||
        (order.side === "sell" && price < order.limit_price_paise)
      )
        continue
      if (this.matching.has(order.id)) continue
      this.matching.add(order.id)
      try {
        const { data, error } = await this.db.rpc("match_paper_order", {
          p_id: order.id,
          p_price_paise: price,
          p_quote_at: quote.asOf,
          p_received_at: quote.receivedAt,
          p_session_at: session.asOf,
        })
        if (error) throw error
        if (data !== "open")
          this.pending = this.pending.filter((o) => o.id !== order.id)
        this.health.lastMatch = Date.now()
      } catch {
        this.health.failures++
        this.health.state = "degraded"
      } finally {
        this.matching.delete(order.id)
      }
    }
  }
}
