import { expect, it } from "vitest"
import {
  retainedMarketKeys,
  type CacheMetadata,
} from "../lib/stox/market-storage"
const row = (
  key: string,
  kind: CacheMetadata["kind"] = "history",
  bytes = 100,
  accessedAt = Date.now()
): CacheMetadata => ({ key, kind, bytes, accessedAt, savedAt: Date.now() })
it("bounds history by 24 least-recently-used entries and 10 MB", () => {
  const rows = Array.from({ length: 30 }, (_, n) =>
    row(String(n), "history", 100, n)
  )
  const keep = retainedMarketKeys(rows)
  expect(keep.size).toBe(24)
  expect(keep.has("0")).toBe(false)
  expect(keep.has("29")).toBe(true)
  expect(
    retainedMarketKeys([
      row("a", "history", 6 * 1024 * 1024, 1),
      row("b", "history", 6 * 1024 * 1024, 2),
    ])
  ).toEqual(new Set(["b"]))
})
it("retains at most 50 instruments and quotes independently", () => {
  const keep = retainedMarketKeys(
    Array.from({ length: 60 }, (_, n) => [
      row(`i${n}`, "instrument", 1, n),
      row(`q${n}`, "quote", 1, n),
    ]).flat()
  )
  expect(keep.size).toBe(100)
  expect(keep.has("q0")).toBe(false)
  expect(keep.has("i59")).toBe(true)
})
it("discards stale, future and corrupt records", () => {
  expect(
    retainedMarketKeys([
      { ...row("stale"), savedAt: Date.now() - 8 * 86400000 },
      { ...row("future"), savedAt: Date.now() + 60000 },
      { ...row("bad"), bytes: NaN },
    ]).size
  ).toBe(0)
})
it("retains 24 ranking selections independently of chart history", () => {
  const keep = retainedMarketKeys(
    Array.from({ length: 30 }, (_, n) => [
      row(`r${n}`, "rankings", 100, n),
      row(`h${n}`, "history", 100, n),
    ]).flat()
  )
  expect(keep.size).toBe(48)
  expect(keep.has("r0")).toBe(false)
  expect(keep.has("r29")).toBe(true)
})
