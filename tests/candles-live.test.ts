import { describe, expect, it } from "vitest"
import {
  normalizeCandles,
  candleBucket,
  mergeMinuteCandles,
} from "../lib/stox/candles"
import { normalizeFeed, feedCandles } from "../lib/stox/feed-normalizer"
import { constituentIsins } from "../lib/stox/membership-import"
import { rankLive } from "../lib/stox/live"
const at = "2026-10-20T04:00:00.000Z"
const sessions = [
  { start: "2026-10-20T03:45:00.000Z", end: "2026-10-20T10:00:00.000Z" },
]
describe("market candle integrity", () => {
  it("preserves OHLCV, zero volume, chronological ordering and deduplication", () => {
    const rows = normalizeCandles([
      [at, 100, 110, 90, 105, 0],
      ["bad", 1, 2, 0, 1, 1],
      [at, 100, 110, 90, 106, 10],
      ["2026-10-20T03:45:00Z", 90, 100, 80, 95, null],
      [at, 100, 95, 90, 105, 10],
    ])
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({
      open: 100,
      high: 110,
      low: 90,
      close: 106,
      volume: 10,
    })
  })
  it("anchors 60-minute bars at 09:15 IST and excludes closed-session timestamps", () => {
    expect(candleBucket(at, 60, sessions)).toBe("2026-10-20T03:45:00.000Z")
    expect(candleBucket("2026-10-20T10:00:00Z", 5, sessions)).toBeNull()
    expect(candleBucket("2026-10-18T04:00:00Z", 5, sessions)).toBeNull()
  })
  it("does not invent an opening price when live data begins mid-bucket", () => {
    const minute = normalizeCandles([
      ["2026-10-20T03:47:00Z", 101, 104, 100, 103, 10],
    ])
    expect(mergeMinuteCandles([], minute, 5, sessions)).toEqual([])
    const history = normalizeCandles([
      ["2026-10-20T03:45:00Z", 98, 102, 97, 101, 30],
    ])
    expect(mergeMinuteCandles(history, minute, 5, sessions)[0]).toMatchObject({
      open: 98,
      high: 104,
      low: 97,
      close: 103,
      volume: null,
    })
  })
})
describe("feed normalization and ranking", () => {
  it("normalizes full feeds and provider minute candles without fabricating missing fields", () => {
    const feed = {
      fullFeed: {
        marketFF: {
          ltpc: { ltp: 105, cp: 100, ltt: String(Date.parse(at)) },
          vtt: "200",
          marketOHLC: {
            ohlc: [
              {
                interval: "I1",
                ts: String(Date.parse(at)),
                open: 101,
                high: 106,
                low: 100,
                close: 105,
                vol: "10",
              },
            ],
          },
        },
      },
    }
    const q = normalizeFeed("NSE_EQ|A", feed, at)!
    expect(q).toMatchObject({
      changePct: 5,
      volume: 200,
      open: null,
      verifiedTime: true,
    })
    expect(feedCandles(feed)[0].volume).toBe(10)
    expect(normalizeFeed("NSE_EQ|A", { ltpc: { ltp: 100 } }, at)).toBeNull()
  })
  it("ranks only members with valid matching movements and stable ties", () => {
    const q = normalizeFeed(
      "A",
      { ltpc: { ltp: 105, cp: 100, ltt: String(Date.parse(at)) } },
      at
    )!
    const members = [
      { key: "B", symbol: "BBB" },
      { key: "A", symbol: "AAA" },
    ]
    expect(
      rankLive(
        members,
        { A: q, B: { ...q, key: "B" }, OUTSIDE: { ...q, changePct: 99 } },
        "gainers"
      ).map((i) => i.key)
    ).toEqual(["A", "B"])
    expect(rankLive(members, { A: q }, "losers")).toEqual([])
  })
  it("parses quoted official CSVs and rejects incomplete replacements", () => {
    const csv = 'Company Name,ISIN Code\n"Example, Ltd",INE123A01010\n'
    expect(constituentIsins(csv, 1)).toEqual(["INE123A01010"])
    expect(() => constituentIsins(csv, 50)).toThrow("Incomplete")
    expect(() => constituentIsins("<html>blocked</html>", 1)).toThrow("ISIN")
  })
})
