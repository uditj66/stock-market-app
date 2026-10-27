import { beforeEach, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ status: vi.fn(), bundle: vi.fn() }))
vi.mock("../lib/stox/ranking-server", () => ({
  rankingStatus: mocks.status,
  rankingBundle: mocks.bundle,
}))
vi.mock("../lib/stox/market-server", () => ({
  resolveInstrument: vi.fn(),
  instrumentsByKeys: vi.fn(),
  searchMarket: vi.fn(),
  screenMarket: vi.fn(),
  coverage: vi.fn(),
  fundamentals: vi.fn(),
  quotes: vi.fn(),
  historyResult: vi.fn(),
  marketSession: vi.fn(),
}))
vi.mock("../lib/stox/discovery-server", () => ({
  discoveryNews: vi.fn(),
  discoveryMtf: vi.fn(),
  discoverySectors: vi.fn(),
}))
vi.mock("next/server", () => ({ after: vi.fn() }))
import { GET } from "../app/api/market/route"
const generation = "00000000-0000-4000-8000-000000000101"
beforeEach(() => vi.resetAllMocks())
it("resolves the latest generation on a single rankings request", async () => {
  mocks.status.mockResolvedValue({ generationId: generation })
  mocks.bundle.mockResolvedValue({
    status: { generationId: generation },
    movers: { data: [] },
  })
  const response = await GET(
    new Request(
      "http://localhost/api/market?type=rankings&universe=nifty50&sort=losers"
    )
  )
  expect(response.status).toBe(200)
  expect(mocks.bundle).toHaveBeenCalledWith(generation, "nifty50", "losers")
  expect(response.headers.get("server-timing")).toMatch(/^rankings;dur=/)
})
it("keeps explicit generation reads pinned", async () => {
  mocks.bundle.mockResolvedValue({ status: { generationId: generation } })
  await GET(
    new Request(
      `http://localhost/api/market?type=rankings&generationId=${generation}&universe=nifty50&sort=volume`
    )
  )
  expect(mocks.status).not.toHaveBeenCalled()
  expect(mocks.bundle).toHaveBeenCalledWith(generation, "nifty50", "volume")
})
it("returns an explicit empty result when no publication exists", async () => {
  const status = { generationId: null }
  mocks.status.mockResolvedValue(status)
  const response = await GET(
    new Request("http://localhost/api/market?type=rankings")
  )
  expect(await response.json()).toEqual({
    status,
    active: null,
    movers: null,
    etfs: null,
  })
  expect(mocks.bundle).not.toHaveBeenCalled()
})
it("rejects invalid filters before making database requests", async () => {
  const response = await GET(
    new Request("http://localhost/api/market?type=rankings&universe=unknown")
  )
  expect(response.status).toBe(400)
  expect(mocks.status).not.toHaveBeenCalled()
  expect(mocks.bundle).not.toHaveBeenCalled()
})
