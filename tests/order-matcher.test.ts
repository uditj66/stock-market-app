import { beforeEach, describe, expect, it, vi } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"
import { OrderMatcher } from "../services/live-feed/order-matcher"
import { fixtureQuote } from "./fixtures"
import type { Quote } from "../lib/stox/domain"

const key = "NSE_EQ|TEST"
let rows: {
  id: string
  instrument_key: string
  side: string
  limit_price_paise: number
  created_at: string
  match_after_at?: string
}[]
const match =
  vi.fn<(...args: unknown[]) => Promise<{ data: string; error: null }>>()
const session =
  vi.fn<
    (
      exchange: "NSE" | "BSE"
    ) => Promise<{ status: string; asOf: string } | null>
  >()
const fallback = vi.fn<(keys: string[]) => Promise<Record<string, Quote>>>()
const discovered = vi.fn<() => void>()
let db: SupabaseClient
beforeEach(() => {
  rows = [
    {
      id: "one",
      instrument_key: key,
      side: "buy",
      limit_price_paise: 10000,
      created_at: new Date(Date.now() - 1000).toISOString(),
    },
  ]
  match.mockReset().mockResolvedValue({ data: "filled", error: null })
  session.mockReset().mockResolvedValue({
    status: "NORMAL_OPEN",
    asOf: new Date().toISOString(),
  })
  fallback.mockReset().mockResolvedValue({})
  discovered.mockReset()
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: async () => ({ data: rows, error: null }),
  }
  db = { from: () => query, rpc: match } as unknown as SupabaseClient
})
const quote = (price = 99) => ({
  ...fixtureQuote(key),
  price,
  asOf: new Date().toISOString(),
  receivedAt: new Date().toISOString(),
  verifiedTime: true,
})
const worker = () =>
  new OrderMatcher(db, () => discovered(), { session, fallback })

describe("background paper order matching", () => {
  it("waits for observations after a modification's activation time", async () => {
    rows[0].match_after_at = new Date().toISOString()
    const oldQuote = {
      ...quote(),
      asOf: new Date(Date.now() - 500).toISOString(),
    }
    const service = worker()
    await service.poll({ [key]: oldQuote })
    expect(match).not.toHaveBeenCalled()
    await service.observe({ [key]: quote() })
    expect(match).toHaveBeenCalledOnce()
  })
  it("keeps database matching failures visible even when the stream is fresh", async () => {
    match.mockRejectedValue(new Error("database unavailable"))
    const service = worker()
    await service.poll({ [key]: quote() })
    expect(service.health.state).toBe("degraded")
    expect(service.health.failures).toBe(1)
  })
  it("discovers and fills persisted orders with no browser, including after restart", async () => {
    const first = worker()
    await first.poll({ [key]: quote(101) })
    expect(first.keys).toEqual([key])
    expect(discovered).toHaveBeenCalledOnce()
    expect(match).not.toHaveBeenCalled()
    first.stop()
    await first.observe({ [key]: quote() })
    expect(match).not.toHaveBeenCalled()
    await worker().poll({ [key]: quote() })
    expect(match).toHaveBeenCalledWith(
      "match_paper_order",
      expect.objectContaining({ p_id: "one", p_price_paise: 9900 })
    )
  })
  it("fails closed on stale quotes, closed sessions, and unavailable sessions", async () => {
    const service = worker()
    await service.poll({
      [key]: { ...quote(), asOf: new Date(Date.now() - 120000).toISOString() },
    })
    expect(match).not.toHaveBeenCalled()
    expect(fallback).toHaveBeenCalledOnce()
    session.mockResolvedValue({
      status: "NORMAL_CLOSE",
      asOf: new Date().toISOString(),
    })
    await service.poll({ [key]: quote() })
    expect(service.health.state).toBe("market_closed")
    session.mockResolvedValue(null)
    await service.poll({ [key]: quote() })
    expect(service.health.state).toBe("degraded")
    expect(match).not.toHaveBeenCalled()
  })
  it("uses bounded fresh REST fallback and exposes provider outages", async () => {
    fallback.mockResolvedValue({ [key]: quote() })
    const service = worker()
    await service.poll({})
    expect(match).toHaveBeenCalledOnce()
    expect(service.health.state).toBe("degraded")
    match.mockClear()
    fallback.mockRejectedValue(new Error("provider unavailable"))
    const restart = worker()
    await restart.poll({})
    expect(match).not.toHaveBeenCalled()
    expect(restart.health.failures).toBe(1)
    expect(restart.health.state).toBe("degraded")
  })
  it("never uses a pre-order quote or a candle's historical range", async () => {
    const service = worker()
    await service.poll({ [key]: { ...quote(101), low: 80 } })
    await service.observe({
      [key]: { ...quote(), asOf: new Date(Date.now() - 2000).toISOString() },
    })
    expect(match).not.toHaveBeenCalled()
  })
  it("handles sell boundaries and repeated ticks without duplicate concurrent RPCs", async () => {
    rows[0].side = "sell"
    let finish!: () => void
    match.mockImplementation(async () => {
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      return { data: "filled", error: null }
    })
    const service = worker()
    await service.poll({ [key]: quote(99) })
    const first = service.observe({ [key]: quote(100) })
    await service.observe({ [key]: quote(101) })
    expect(match).toHaveBeenCalledOnce()
    finish()
    await first
  })
})
