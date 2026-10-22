import { beforeEach, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), provider: vi.fn() }))
vi.mock("../lib/stox/data-provider", () => ({
  database: () => ({ rpc: mocks.rpc }),
  provider: mocks.provider,
  AppError: class extends Error {
    constructor(
      public code: string,
      message: string,
      public status: number
    ) {
      super(message)
    }
  },
}))
import { cachedHistory } from "../lib/stox/history-cache"
const timings = vi.fn().mockResolvedValue([])
const cached = {
  data: [],
  sessionDate: null,
  cacheUpdatedAt: new Date().toISOString(),
  lastCandleAt: null,
  cacheState: "fresh",
}
beforeEach(() => {
  vi.clearAllMocks()
  timings.mockResolvedValue([])
})
it("returns stale history before provider work and defers one owned refresh", async () => {
  mocks.rpc
    .mockResolvedValueOnce({
      data: {
        claimed: true,
        fresh: false,
        payload: cached,
        updated_at: new Date(Date.now() - 120000).toISOString(),
      },
    })
    .mockResolvedValue({ data: true })
  mocks.provider.mockResolvedValue({ data: { candles: [] } })
  const tasks: (() => Promise<void>)[] = []
  const result = await cachedHistory(
    "index",
    "1Y",
    "candles",
    "day",
    timings,
    (task) => tasks.push(task)
  )
  expect(result.cacheState).toBe("stale")
  expect(mocks.provider).not.toHaveBeenCalled()
  expect(tasks).toHaveLength(1)
  await tasks[0]()
  expect(mocks.provider).toHaveBeenCalledTimes(1)
  expect(mocks.rpc).toHaveBeenCalledWith(
    "finish_market_cache_owned",
    expect.objectContaining({
      p_payload: expect.objectContaining({ cacheState: "fresh" }),
    })
  )
})
it("does not duplicate an active refresh and keeps the payload unchanged", async () => {
  mocks.rpc.mockResolvedValue({
    data: {
      claimed: false,
      fresh: false,
      payload: cached,
      updated_at: new Date().toISOString(),
    },
  })
  const defer = vi.fn()
  const result = await cachedHistory(
    "index",
    "1Y",
    "candles",
    "day",
    timings,
    defer
  )
  expect(result.data).toBe(cached.data)
  expect(defer).not.toHaveBeenCalled()
})
it("preserves the stale payload on refresh failure and releases the owner", async () => {
  mocks.rpc
    .mockResolvedValueOnce({
      data: {
        claimed: true,
        fresh: false,
        payload: cached,
        updated_at: new Date().toISOString(),
      },
    })
    .mockResolvedValue({ data: true })
  mocks.provider.mockRejectedValue(new Error("Provider down"))
  const tasks: (() => Promise<void>)[] = []
  const result = await cachedHistory(
    "index",
    "1Y",
    "candles",
    "day",
    timings,
    (task) => tasks.push(task)
  )
  const spy = vi.spyOn(console, "error").mockImplementation(() => {})
  await tasks[0]()
  spy.mockRestore()
  expect(result.data).toBe(cached.data)
  expect(mocks.rpc).not.toHaveBeenCalledWith(
    "finish_market_cache_owned",
    expect.anything()
  )
  expect(mocks.rpc).toHaveBeenCalledWith(
    "release_market_cache_owned",
    expect.anything()
  )
})
it("returns a retryable busy response on an empty cache", async () => {
  mocks.rpc.mockResolvedValue({
    data: { claimed: false, payload: null, fresh: false },
  })
  await expect(
    cachedHistory("index", "1Y", "candles", "day", timings)
  ).rejects.toMatchObject({ code: "RATE_LIMIT", status: 429 })
})
