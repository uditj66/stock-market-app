import type { Candle, TradingSession } from "./candles"
import { CHART_INTERVALS, type ChartRange } from "./chart-history"
import {
  MARKET_CACHE_MAX_AGE,
  readMarketCache,
  writeMarketCache,
} from "./market-storage"

export type ChartRequest = {
  instrument: string
  range: ChartRange
  interval: string
}
export type ChartPayload = {
  data: Candle[]
  sessions?: TradingSession[]
  sessionDate?: string | null
  cacheUpdatedAt?: string
  lastCandleAt?: string | null
  cacheState?: "fresh" | "stale"
  retryAfterMs?: number
}
export type ChartSnapshot = {
  request: ChartRequest
  data?: ChartPayload
  cached: boolean
  refreshing: boolean
  error: string
  receivedAt: number
}
export const chartKey = (r: ChartRequest) =>
  `history:v6:${r.instrument}:${r.range}:candles:${r.interval}`
export const chartUrl = (r: ChartRequest) =>
  `/api/market?type=history&key=${encodeURIComponent(r.instrument)}&range=${r.range}&format=candles&interval=${r.interval}`
export function validChart(value: unknown): value is ChartPayload {
  if (
    !value ||
    typeof value !== "object" ||
    !Array.isArray((value as ChartPayload).data)
  )
    return false
  const p = value as ChartPayload
  return (
    p.data.every(
      (c, i) =>
        c &&
        Number.isFinite(Date.parse(c.time)) &&
        [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
        c.low <= Math.min(c.open, c.close) &&
        c.high >= Math.max(c.open, c.close) &&
        (c.volume === null || (Number.isFinite(c.volume) && c.volume >= 0)) &&
        (!i || c.time > p.data[i - 1].time)
    ) &&
    (!p.sessions ||
      (Array.isArray(p.sessions) &&
        p.sessions.every(
          (s) =>
            Number.isFinite(Date.parse(s.start)) &&
            Date.parse(s.end) > Date.parse(s.start)
        )))
  )
}
type Entry = {
  snapshot: ChartSnapshot
  listeners: Set<() => void>
  inflight?: Promise<void>
  controller?: AbortController
  hydration?: Promise<void>
  foreground: boolean
}
type Options = {
  fetcher?: typeof fetch
  read?: typeof readMarketCache
  write?: typeof writeMarketCache
}
export type ChartLoadOptions = {
  schedule?: <T>(task: () => Promise<T>) => Promise<T>
  signal?: AbortSignal
}
export class ChartResources {
  private entries = new Map<string, Entry>()
  private speculative?: Entry
  constructor(private options: Options = {}) {}
  private entry(request: ChartRequest) {
    const key = chartKey(request)
    let e = this.entries.get(key)
    if (!e) {
      e = {
        snapshot: {
          request,
          cached: false,
          refreshing: false,
          error: "",
          receivedAt: 0,
        },
        listeners: new Set(),
        foreground: false,
      }
      this.entries.set(key, e)
      for (const [k, old] of this.entries) {
        if (this.entries.size <= 24) break
        if (k !== key && !old.listeners.size && !old.inflight)
          this.entries.delete(k)
      }
    }
    return e
  }
  get = (request: ChartRequest) => {
    const e = this.entry(request)
    const at =
      Date.parse(e.snapshot.data?.cacheUpdatedAt ?? "") || e.snapshot.receivedAt
    if (e.snapshot.data && Date.now() - at > MARKET_CACHE_MAX_AGE)
      e.snapshot = { ...e.snapshot, data: undefined, receivedAt: 0 }
    return e.snapshot
  }
  subscribe = (request: ChartRequest, listener: () => void) => {
    const e = this.entry(request)
    e.listeners.add(listener)
    return () => {
      e.listeners.delete(listener)
    }
  }
  private publish(e: Entry, value: Partial<ChartSnapshot>) {
    e.snapshot = { ...e.snapshot, ...value }
    e.listeners.forEach((l) => l())
  }
  hydrate = (request: ChartRequest): Promise<void> => {
    const e = this.entry(request)
    return (e.hydration ??= (async () => {
      try {
        const stored = await (this.options.read ?? readMarketCache)(
          chartKey(request)
        )
        const row = stored as
          { payload?: unknown; receivedAt?: number } | undefined
        if (
          !e.snapshot.data &&
          row?.payload &&
          validChart(row.payload) &&
          Number.isFinite(row.receivedAt) &&
          Date.now() -
            (Date.parse(row.payload.cacheUpdatedAt ?? "") || row.receivedAt!) <=
            MARKET_CACHE_MAX_AGE
        ) {
          this.publish(e, {
            data: row.payload,
            cached: true,
            receivedAt: row.receivedAt,
          })
        }
      } catch {
        // Storage is optional; the network path remains available.
      }
    })())
  }
  async load(
    request: ChartRequest,
    force = false,
    speculative = false,
    options: ChartLoadOptions = {}
  ): Promise<void> {
    const e = this.entry(request),
      key = chartKey(request)
    if (!speculative) {
      e.foreground = true
      if (
        this.speculative &&
        this.speculative !== e &&
        !this.speculative.foreground
      )
        this.speculative.controller?.abort()
    } else if (
      this.speculative &&
      this.speculative !== e &&
      this.speculative.inflight
    )
      return
    if (e.inflight) return e.inflight
    const ttl = CHART_INTERVALS[request.range].timed ? 60000 : 3600000
    const at =
      Date.parse(e.snapshot.data?.cacheUpdatedAt ?? "") || e.snapshot.receivedAt
    if (
      !force &&
      e.snapshot.data &&
      !e.snapshot.cached &&
      Date.now() - at < ttl &&
      e.snapshot.data.cacheState !== "stale"
    ) {
      e.foreground = false
      return
    }
    void this.hydrate(request)
    const controller = new AbortController()
    e.controller = controller
    if (speculative) this.speculative = e
    this.publish(e, { refreshing: true, error: "" })
    const start =
      typeof performance === "undefined" ? Date.now() : performance.now()
    // A cancelled optional consumer must not cancel another subscriber's work.
    const abandoned = () => options.signal?.aborted && !e.listeners.size
    e.inflight = (async () => {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const fetchAttempt = async () => {
            if (controller.signal.aborted || abandoned())
              throw new DOMException("Chart request cancelled", "AbortError")
            const response = await (this.options.fetcher ?? fetch)(
              chartUrl(request) + (speculative ? "&prefetch=true" : ""),
              {
                signal: AbortSignal.any([
                  controller.signal,
                  AbortSignal.timeout(40000),
                ]),
              }
            )
            const body = await response.json()
            return { response, body }
          }
          const { response, body } = await (options.schedule
            ? options.schedule(fetchAttempt)
            : fetchAttempt())
          if (!response.ok) {
            const transient =
              response.status === 429 ||
              response.status === 502 ||
              response.status === 503 ||
              response.status === 504
            if (
              transient &&
              attempt < 3 &&
              ![
                "TOKEN_EXPIRED",
                "TOKEN_MISSING",
                "INVALID_INPUT",
                "UNAUTHORIZED",
              ].includes(body.error?.code)
            ) {
              await this.pause(
                Math.max(
                  500,
                  Math.min(
                    10000,
                    Number(body.retryAfterMs) || 1000 * 2 ** attempt
                  )
                ),
                controller.signal
              )
              continue
            }
            throw new Error(
              body.error?.message ?? "Chart could not be refreshed."
            )
          }
          if (!validChart(body))
            throw new Error("The chart response was invalid.")
          const receivedAt = Date.now()
          if (controller.signal.aborted) return
          this.publish(e, {
            data: body,
            cached: body.cacheState === "stale",
            receivedAt,
            error: "",
          })
          void (this.options.write ?? writeMarketCache)(key, "history", {
            payload: body,
            receivedAt,
          })
          if (typeof performance !== "undefined")
            performance.measure("stox:chart-history", {
              start,
              duration: performance.now() - start,
              detail: { key, cacheState: body.cacheState ?? "fresh" },
            })
          if (body.cacheState === "stale" && attempt < 3) {
            await this.pause(
              body.retryAfterMs ?? 1000 * 2 ** attempt,
              controller.signal
            )
            continue
          }
          return
        } catch (error) {
          if (!controller.signal.aborted && !abandoned())
            this.publish(e, {
              error:
                error instanceof Error
                  ? error.message
                  : "Chart could not be refreshed.",
            })
          return
        }
      }
    })().finally(() => {
      e.inflight = undefined
      e.foreground = false
      if (this.speculative === e) this.speculative = undefined
      this.publish(e, { refreshing: false })
    })
    return e.inflight
  }
  private pause(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error("Aborted"))
        return
      }
      const abort = () => {
        clearTimeout(timer)
        reject(new Error("Aborted"))
      }
      const timer = setTimeout(
        () => {
          signal.removeEventListener("abort", abort)
          resolve()
        },
        Math.min(10000, Math.max(500, ms))
      )
      signal.addEventListener("abort", abort, { once: true })
    })
  }
}
export const chartResources = new ChartResources()
