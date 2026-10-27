import { expect, it, vi } from "vitest"
import {
  RankingResources,
  rankingKey,
  validRankingBundle,
} from "../lib/stox/ranking-resource"
import { MARKET_CACHE_MAX_AGE } from "../lib/stox/market-storage"
import { fixtureCoverage, listing } from "./fixtures"
const first = "00000000-0000-4000-8000-000000000101"
const second = "00000000-0000-4000-8000-000000000102"
function bundle(generationId = first) {
  const status = {
    generationId,
    publishedAt: generationId === second ? "2026-10-27T10:00:00Z" : "2026-10-27T09:00:00Z",
    startedAt: null,
    collectedAt: null,
    session: "closed",
    enabled: true,
    serving: true,
    delayed: false,
  }
  const page = {
    data: [{ ...listing, price: 100, changePct: 1, volume: null }],
    coverage: { ...fixtureCoverage, snapshotId: generationId },
  }
  return { status, active: page, movers: page, etfs: page }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status })
function setup(fetcher = vi.fn<typeof fetch>()) {
  const read = vi.fn().mockResolvedValue(undefined)
  const write = vi.fn().mockResolvedValue(undefined)
  return {
    fetcher,
    read,
    write,
    resource: new RankingResources({ fetcher, read, write }),
  }
}
it("requests latest rows immediately without a generation or completed storage read", async () => {
  const { resource, fetcher, read } = setup()
  read.mockReturnValue(new Promise(() => {}))
  fetcher.mockResolvedValue(response(bundle()))
  await resource.load("nifty100", "losers")
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(String(fetcher.mock.calls[0][0])).not.toContain("generationId")
  expect(resource.get("nifty100", "losers").data?.status.generationId).toBe(
    first
  )
})
it("hydrates saved rows while requests are held; shares inflight work and skips unchanged generations", async () => {
  const { resource, fetcher, read } = setup()
  const held = deferred<Response>()
  read.mockResolvedValue({ bundle: bundle(), receivedAt: Date.now() })
  fetcher.mockReturnValue(held.promise)
  const a = resource.load("nifty100", "losers")
  const b = resource.load("nifty100", "losers", first)
  await resource.hydrate("nifty100", "losers")
  expect(resource.get("nifty100", "losers").data?.status.generationId).toBe(
    first
  )
  expect(resource.get("nifty100", "losers").refreshing).toBe(true)
  expect(fetcher).toHaveBeenCalledTimes(1)
  held.resolve(response(bundle()))
  await Promise.all([a, b])
  await resource.load("nifty100", "losers", first)
  expect(fetcher).toHaveBeenCalledTimes(1)
})
it("keeps selections separate and reuses returning selections", async () => {
  const { resource, fetcher } = setup()
  const held = deferred<Response>()
  fetcher
    .mockReturnValueOnce(held.promise)
    .mockResolvedValueOnce(response(bundle(second)))
  const old = resource.load("nifty50", "gainers")
  await resource.load("total", "losers")
  held.resolve(response(bundle()))
  await old
  expect(resource.get("total", "losers").data?.status.generationId).toBe(second)
  await resource.load("nifty50", "gainers", first)
  expect(fetcher).toHaveBeenCalledTimes(2)
})
it("advances a whole bundle after a generation changes during an inflight request", async () => {
  const { resource, fetcher } = setup()
  const held = deferred<Response>()
  fetcher
    .mockReturnValueOnce(held.promise)
    .mockResolvedValueOnce(response(bundle(second)))
  const a = resource.load("all", "volume")
  const b = resource.load("all", "volume", second)
  held.resolve(response(bundle()))
  await Promise.all([a, b])
  const data = resource.get("all", "volume").data!
  expect([
    data.status.generationId,
    data.active.coverage.snapshotId,
    data.movers.coverage.snapshotId,
    data.etfs.coverage.snapshotId,
  ]).toEqual([second, second, second, second])
})
it("does not let slow hydration overwrite a successful network response", async () => {
  const { resource, fetcher, read } = setup()
  const held = deferred<unknown>()
  read.mockReturnValue(held.promise)
  fetcher.mockResolvedValue(response(bundle(second)))
  await resource.load("all", "volume")
  held.resolve({ bundle: bundle(), receivedAt: Date.now() })
  await resource.hydrate("all", "volume")
  expect(resource.get("all", "volume").data?.status.generationId).toBe(second)
})
it.each([
  { bundle: {}, receivedAt: Date.now() },
  { bundle: bundle(), receivedAt: Date.now() - MARKET_CACHE_MAX_AGE - 1000 },
  { bundle: bundle(), receivedAt: Date.now() + 60000 },
])("rejects invalid persisted data: %j", async (saved) => {
  const { resource, read } = setup()
  read.mockResolvedValue(saved)
  await resource.hydrate("all", "volume")
  expect(resource.get("all", "volume").data).toBeNull()
})
it("blocked storage does not block the network", async () => {
  const { resource, read, fetcher } = setup()
  read.mockRejectedValue(new Error("Blocked"))
  fetcher.mockResolvedValue(response(bundle()))
  await resource.load("all", "volume")
  expect(resource.get("all", "volume").data).not.toBeNull()
})
it("retains saved rows and timestamps after refresh failure", async () => {
  const { resource, read, fetcher } = setup()
  const saved = bundle()
  read.mockResolvedValue({ bundle: saved, receivedAt: Date.now() })
  await resource.hydrate("all", "volume")
  fetcher.mockResolvedValue(
    response({ error: { message: "Unavailable" } }, 503)
  )
  await resource.load("all", "volume")
  expect(resource.get("all", "volume").data).toEqual(saved)
  expect(resource.get("all", "volume").error).toBe("Unavailable")
})
it("recovers a 410 through the latest-generation endpoint", async () => {
  const { resource, fetcher } = setup()
  fetcher
    .mockResolvedValueOnce(response({}, 410))
    .mockResolvedValueOnce(response(bundle(second)))
  await resource.load("all", "volume", first)
  expect(String(fetcher.mock.calls[0][0])).toContain(first)
  expect(String(fetcher.mock.calls[1][0])).not.toContain("generationId")
  expect(resource.get("all", "volume").data?.status.generationId).toBe(second)
})
it("settles without a skeleton when no published generation exists", async () => {
  const { resource, fetcher } = setup()
  fetcher.mockResolvedValue(
    response({
      status: { ...bundle().status, generationId: null },
      active: null,
      movers: null,
      etfs: null,
    })
  )
  await resource.load("all", "volume")
  expect(resource.get("all", "volume").status?.generationId).toBeNull()
  expect(resource.get("all", "volume").refreshing).toBe(false)
  expect(resource.get("all", "volume").error).toBe("")
})
it("rejects mixed-generation bundles", () => {
  expect(validRankingBundle({ ...bundle(), etfs: bundle(second).etfs })).toBe(
    false
  )
  expect(rankingKey("all", "volume")).not.toBe(rankingKey("all", "losers"))
})

it("does not roll back a newer bundle when an obsolete generation finishes later", async () => {
  const { resource, fetcher } = setup()
  const newer = bundle(second)
  newer.status.publishedAt = "2026-10-27T10:00:00Z"
  const older = bundle(first)
  older.status.publishedAt = "2026-10-27T09:00:00Z"
  fetcher
    .mockResolvedValueOnce(response(newer))
    .mockResolvedValueOnce(response(older))
  await resource.load("all", "volume")
  await resource.load("all", "volume", first)
  expect(resource.get("all", "volume").data?.status.generationId).toBe(second)
})
