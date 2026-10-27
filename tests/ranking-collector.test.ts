import { describe, expect, it, vi } from "vitest"
import {
  collectRankings,
  compactQuotes,
  type CollectorDependencies,
} from "../supabase/functions/market-rankings/worker"

const now = Date.parse("2026-10-27T07:30:00Z")
const windows = [{ start: "2026-10-27T03:45:00Z", end: "2026-10-27T10:00:00Z" }]
function fixture(count = 1200) {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const keys = Array.from({ length: count }, (_, i) => `NSE_EQ|K${i}`)
  let serial = 0,
    active = 0,
    peak = 0
  const rpc = vi.fn<CollectorDependencies["rpc"]>(async (name, args = {}) => {
    calls.push({ name, args })
    if (name === "ranking_begin")
      return {
        keys: { NSE_EQ: keys.map((k) => k.split("|")[1]).join("\n") },
        expected: count,
      }
    if (name === "acquire_provider_budget") return true
    if (name === "ranking_publish") return { priced: count }
    return null
  })
  const fetcher = vi.fn<typeof fetch>(async (url) => {
    active++
    peak = Math.max(peak, active)
    await new Promise((resolve) => setTimeout(resolve, 1))
    active--
    const batch = new URL(String(url)).searchParams
      .get("instrument_key")!
      .split(",")
    return Response.json({
      status: "success",
      data: Object.fromEntries(
        batch.map((key) => [
          key,
          {
            instrument_token: key,
            last_price: 100,
            net_change: -2,
            volume: 1234,
            timestamp: new Date(now).toISOString(),
          },
        ])
      ),
    })
  })
  return {
    calls,
    keys,
    rpc,
    fetcher,
    peak: () => peak,
    deps: { rpc, fetch: fetcher, now: () => now, uuid: () => `id-${++serial}` },
    config: {
      token: "test-token",
      sessions: windows,
      session_checked_at: new Date(now).toISOString(),
    },
  }
}
describe("shared ranking collector", () => {
  it("collects 500-key batches with at most three workers and publishes only after every write", async () => {
    const f = fixture(1700)
    const result = await collectRankings(f.deps, f.config)
    expect(result).toMatchObject({
      status: "published",
      expected: 1700,
      failedBatches: 0,
    })
    expect(f.fetcher).toHaveBeenCalledTimes(4)
    expect(f.peak()).toBe(3)
    const stages = f.calls.filter((c) => c.name === "ranking_stage")
    expect(
      stages.map((c) => (c.args.p_quotes as unknown[]).length).sort()
    ).toEqual([200, 500, 500, 500])
    expect(f.calls.at(-1)?.name).toBe("ranking_publish")
  })
  it("settles in-flight workers and never publishes when a provider batch fails", async () => {
    const f = fixture()
    f.fetcher.mockResolvedValueOnce(new Response("error", { status: 502 }))
    expect(await collectRankings(f.deps, f.config)).toMatchObject({
      status: "failed",
      code: "PROVIDER_ERROR_502",
    })
    expect(f.calls.some((c) => c.name === "ranking_publish")).toBe(false)
    expect(f.calls.at(-1)?.name).toBe("ranking_fail")
  })
  it("does not fabricate missing quotes and preserves valid zero volume", () => {
    const rows = compactQuotes(["a", "b"], {
      a: {
        instrument_token: "a",
        last_price: 10,
        net_change: 0,
        volume: 0,
        timestamp: "2026-10-27T07:30:00Z",
      },
    })
    expect(rows[0]).toMatchObject({
      price: 10,
      change: 0,
      changePct: 0,
      volume: 0,
    })
    expect(rows[1]).toEqual({
      key: "b",
      price: null,
      change: null,
      changePct: null,
      volume: null,
      asOf: null,
    })
  })
  it("honors provider cooldowns without immediate retries", async () => {
    const f = fixture(10)
    f.fetcher.mockResolvedValue(
      new Response("limited", {
        status: 429,
        headers: { "Retry-After": "120" },
      })
    )
    await collectRankings(f.deps, f.config)
    expect(f.fetcher).toHaveBeenCalledTimes(1)
    expect(f.calls.at(-1)).toMatchObject({
      name: "ranking_fail",
      args: {
        p_code: "RATE_LIMIT_UPSTREAM",
        p_retry_after: new Date(now + 120000).toISOString(),
      },
    })
  })
  it("stops on token expiry or a shared budget denial", async () => {
    const f = fixture(10)
    expect(
      await collectRankings(f.deps, {
        ...f.config,
        expiry: new Date(now - 1).toISOString(),
      })
    ).toMatchObject({ code: "TOKEN_EXPIRED" })
    expect(f.fetcher).not.toHaveBeenCalled()
    f.rpc.mockImplementation(async (name) =>
      name === "ranking_begin" ? { keys: { NSE_EQ: "a" }, expected: 1 } : false
    )
    expect(await collectRankings(f.deps, f.config)).toMatchObject({
      code: "RATE_LIMIT_BUDGET",
    })
  })
  it("collects a closing generation only once, including nonstandard sessions", async () => {
    const f = fixture(1),
      end = "2026-10-27T07:29:00Z"
    const config = {
      ...f.config,
      sessions: [{ start: "2026-10-27T06:00:00Z", end }],
    }
    expect(await collectRankings(f.deps, config)).toMatchObject({
      status: "published",
    })
    expect(f.calls.at(-1)?.args.p_final_for).toBe(new Date(end).toISOString())
    expect(
      await collectRankings(f.deps, {
        ...config,
        final_for: "2026-10-27T07:29:00+00:00",
      })
    ).toEqual({ status: "market_closed" })
  })
  it("does not begin collection while another owner holds the lease", async () => {
    const f = fixture(1)
    f.rpc.mockResolvedValue(null)
    expect(await collectRankings(f.deps, f.config)).toEqual({
      status: "leased_or_cooling_down",
    })
    expect(f.fetcher).not.toHaveBeenCalled()
  })
  it("recovers one missed closing refresh after a restart later in the evening", async () => {
    const f = fixture(1)
    const config = {
      ...f.config,
      sessions: [
        { start: "2026-10-27T03:45:00Z", end: "2026-10-27T05:00:00Z" },
      ],
    }
    expect(await collectRankings(f.deps, config)).toMatchObject({
      status: "published",
    })
  })
})
