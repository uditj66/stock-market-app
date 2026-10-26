import { beforeEach, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  provider: vi.fn(),
  screen: vi.fn(),
  instruments: vi.fn(),
}))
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
vi.mock("../lib/stox/market-data", () => ({
  screenMarket: mocks.screen,
  instrumentsByKeys: mocks.instruments,
}))
import {
  cachedDiscovery,
  discoveryNews,
  discoveryMtf,
} from "../lib/stox/discovery-server"
import { listing } from "./fixtures"
beforeEach(() => {
  vi.resetAllMocks()
})
it("serves fresh shared data without another provider request", async () => {
  const cached = {
    data: [],
    fetchedAt: new Date().toISOString(),
    asOf: null,
    stale: false,
  }
  mocks.rpc.mockResolvedValue({ data: { claimed: false, payload: cached } })
  const load = vi.fn()
  expect(await cachedDiscovery("news", 300, load)).toEqual(cached)
  expect(load).not.toHaveBeenCalled()
})
it.each(["PROVIDER_AUTH", "RATE_LIMIT"])(
  "retains labelled stale data after %s and releases its lease",
  async (code) => {
    const cached = {
      data: [{ headline: "Retained" }],
      fetchedAt: new Date(Date.now() - 600000).toISOString(),
      asOf: null,
      stale: false,
    }
    mocks.rpc
      .mockResolvedValueOnce({ data: { claimed: true, payload: cached } })
      .mockResolvedValue({ data: true })
    const result = await cachedDiscovery("news", 300, async () => {
      throw new Error(code)
    })
    expect(result.stale).toBe(true)
    expect(result.data).toEqual(cached.data)
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      "release_market_cache_owned",
      expect.any(Object)
    )
  }
)
it("rejects expired cache and cannot bypass an active refresh lease", async () => {
  mocks.rpc.mockResolvedValue({
    data: {
      claimed: false,
      payload: {
        data: [],
        fetchedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
      },
    },
  })
  const load = vi.fn()
  await expect(cachedDiscovery("news", 300, load)).rejects.toThrow("refreshing")
  expect(load).not.toHaveBeenCalled()
})
it("news uses bounded public instrument keys rather than the provider account portfolio", async () => {
  mocks.rpc
    .mockResolvedValueOnce({ data: { claimed: true, payload: null } })
    .mockResolvedValue({ data: true })
  mocks.screen.mockResolvedValue({
    data: Array.from({ length: 50 }, (_, n) => ({
      ...listing,
      key: `NSE_EQ|${n}`,
    })),
    coverage: { snapshotAt: null },
  })
  mocks.provider.mockResolvedValue({ data: [] })
  await discoveryNews()
  const path = mocks.provider.mock.calls[0][0] as string
  const url = new URL(path, "https://api.upstox.com")
  expect(url.searchParams.get("category")).toBe("instrument_keys")
  expect(url.searchParams.get("instrument_keys")!.split(",")).toHaveLength(30)
  expect(mocks.rpc).toHaveBeenCalledWith(
    "finish_market_cache_owned",
    expect.objectContaining({
      p_payload: expect.objectContaining({ stale: false }),
    })
  )
})
it("rejects malformed MTF responses instead of caching them as an empty success", async () => {
  mocks.rpc
    .mockResolvedValueOnce({ data: { claimed: true, payload: null } })
    .mockResolvedValue({ data: true })
  mocks.provider.mockResolvedValue({ data: {} })
  await expect(discoveryMtf()).rejects.toThrow("MTF data")
  expect(mocks.rpc).not.toHaveBeenCalledWith(
    "finish_market_cache_owned",
    expect.any(Object)
  )
})
