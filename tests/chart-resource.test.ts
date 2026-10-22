import { afterEach, describe, expect, it, vi } from "vitest"
import {
  ChartResources,
  chartKey,
  validChart,
  type ChartRequest,
} from "../lib/stox/chart-resource"
import { fixtureQuote } from "./fixtures"
import { isCurrentQuote } from "../lib/stox/quote-freshness"
import { mergeQuotes } from "../lib/stox/quote-state"
const request: ChartRequest = {
  instrument: "NSE_INDEX|Nifty 50",
  range: "1Y",
  interval: "day",
}
const payload = () => ({
  data: [
    {
      time: "2026-10-20T00:00:00.000Z",
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: null,
    },
  ],
  cacheUpdatedAt: new Date().toISOString(),
  cacheState: "fresh",
})
const storage = {
  read: vi.fn().mockResolvedValue(undefined),
  write: vi.fn().mockResolvedValue(undefined),
}
afterEach(() => vi.useRealTimers())
describe("chart resources", () => {
  it("deduplicates requests and returns a fresh cached range without another fetch", async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(async () => Response.json(payload()))
    const resource = new ChartResources({ ...storage, fetcher })
    await Promise.all([resource.load(request), resource.load(request)])
    const stored = resource.get(request)
    await resource.load(request)
    expect(resource.get(request).data).toBe(stored.data)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await resource.load(request, true)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it("isolates ranges and instrument responses when earlier requests finish last", async () => {
    let resolveFirst!: (response: Response) => void
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirst = resolve
          })
      )
      .mockResolvedValueOnce(Response.json({ ...payload(), data: [] }))
    const resource = new ChartResources({ ...storage, fetcher })
    const first = resource.load(request)
    const second = { ...request, range: "1W" as const, interval: "5" }
    await resource.load(second)
    resolveFirst(Response.json(payload()))
    await first
    expect(resource.get(second).data?.data).toEqual([])
    expect(resource.get(request).data?.data).toHaveLength(1)
    expect(chartKey({ ...request, instrument: "other" })).not.toBe(
      chartKey(request)
    )
  })
  it("restores persisted candles while the network is pending and retains them on failure", async () => {
    let resolveFetch!: (r: Response) => void
    const resource = new ChartResources({
      ...storage,
      read: vi
        .fn()
        .mockResolvedValue({ payload: payload(), receivedAt: Date.now() }),
      fetcher: vi.fn().mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve
          })
      ),
    })
    const task = resource.load(request)
    await Promise.resolve()
    await Promise.resolve()
    expect(resource.get(request).cached).toBe(true)
    resolveFetch(
      Response.json(
        { error: { message: "Expired", code: "TOKEN_EXPIRED" } },
        { status: 401 }
      )
    )
    await task
    expect(resource.get(request).data?.data).toHaveLength(1)
    expect(resource.get(request).error).toBe("Expired")
  })
  it("ignores corrupt and expired storage", async () => {
    for (const stored of [
      { payload: { data: [{ bad: true }] }, receivedAt: Date.now() },
      {
        payload: { ...payload(), cacheUpdatedAt: "2020-01-01" },
        receivedAt: Date.now(),
      },
    ]) {
      const resource = new ChartResources({
        ...storage,
        read: vi.fn().mockResolvedValue(stored),
        fetcher: vi
          .fn()
          .mockResolvedValue(
            Response.json(
              { error: { message: "Unavailable" } },
              { status: 401 }
            )
          ),
      })
      await resource.load(request)
      expect(resource.get(request).data).toBeUndefined()
    }
    expect(validChart({ data: [{ time: "bad" }] })).toBe(false)
  })
  it("retries transient responses at most three times and preserves stale data", async () => {
    vi.useFakeTimers()
    const fetcher = vi
      .fn()
      .mockImplementation(async () =>
        Response.json({ ...payload(), cacheState: "stale", retryAfterMs: 500 })
      )
    const resource = new ChartResources({ ...storage, fetcher })
    const task = resource.load(request)
    await vi.runAllTimersAsync()
    await task
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(resource.get(request).data?.data).toHaveLength(1)
    expect(resource.get(request).cached).toBe(true)
  })
  it("does not revalidate across midnight until TTL expires, and keys do not contain a date", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-10-23T18:29:50Z"))
    const fetcher = vi
      .fn()
      .mockImplementation(async () => Response.json(payload()))
    const resource = new ChartResources({ ...storage, fetcher })
    await resource.load(request)
    vi.advanceTimersByTime(20000)
    await resource.load(request)
    expect(fetcher).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(8 * 86400000)
    expect(resource.get(request).data).toBeUndefined()
  })
  it("allows only one speculative request and preempts it for a foreground selection", async () => {
    const signals: AbortSignal[] = []
    const pending: ((value: Response) => void)[] = []
    const fetcher = vi.fn().mockImplementation(
      (_url, options) =>
        new Promise<Response>((resolve, reject) => {
          signals.push(options.signal)
          pending.push(resolve)
          options.signal.addEventListener(
            "abort",
            () => reject(new Error("Aborted")),
            { once: true }
          )
        })
    )
    const resource = new ChartResources({ ...storage, fetcher })
    const first = resource.load(request, false, true)
    const second = { ...request, range: "1M" as const, interval: "60" }
    await resource.load(second, false, true)
    expect(fetcher).toHaveBeenCalledTimes(1)
    const foreground = resource.load(second)
    expect(signals[0].aborted).toBe(true)
    pending[1](Response.json(payload()))
    await Promise.all([first, foreground])
    expect(resource.get(second).data?.data).toHaveLength(1)
    expect(resource.get(request).error).toBe("")
  })
})
it("restored quotes cannot enable orders or overwrite current quotes", () => {
  const q = fixtureQuote(),
    cached = { ...q, cached: true, verifiedTime: false }
  expect(isCurrentQuote(cached)).toBe(false)
  expect(mergeQuotes({ [q.key]: q }, { [q.key]: cached })[q.key]).toBe(q)
  expect(mergeQuotes({ [q.key]: cached }, { [q.key]: q })[q.key]).toBe(q)
})
