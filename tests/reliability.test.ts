import { describe, expect, it } from "vitest"
import {
  mergeMinuteCandles,
  candleBucket,
  normalizeCandles,
} from "../lib/stox/candles"
import { chartUpdate } from "../lib/stox/chart-update"
import { isCurrentQuote } from "../lib/stox/quote-freshness"
import { analytics } from "../lib/stox/domain"
import { fixtureQuote, emptyAccount } from "./fixtures"
const sessions = [
  { start: "2026-10-18T12:30:00.000Z", end: "2026-10-18T13:30:00.000Z" },
]
const bar = (time: string, close = 100, volume: number | null = 10) => ({
  time,
  open: 100,
  high: 110,
  low: 90,
  close,
  volume,
})
describe("session-aware candle integrity", () => {
  it("supports weekend special sessions and refuses to guess missing timings", () => {
    expect(candleBucket("2026-10-18T12:37:00Z", 5, sessions)).toBe(
      "2026-10-18T12:35:00.000Z"
    )
    expect(candleBucket("2026-10-18T12:37:00Z", 5)).toBeNull()
    expect(candleBucket("2026-10-18T13:30:00Z", 5, sessions)).toBeNull()
  })
  it("deduplicates updates and reports missing interval volume", () => {
    const a = bar(sessions[0].start),
      b = bar("2026-10-18T12:32:00.000Z", 103)
    const result = mergeMinuteCandles([], [a, a, b], 5, sessions)
    expect(result[0]).toMatchObject({ close: 103, volume: null })
    const contiguous = mergeMinuteCandles(
      [],
      [a, a, bar("2026-10-18T12:31:00.000Z", 102)],
      5,
      sessions
    )
    expect(contiguous[0].volume).toBe(20)
  })
  it("never regresses completed historical bars or accepts older live observations", () => {
    const history = {
      ...bar(sessions[0].start, 109, 100),
      observedAt: "2026-10-18T12:40:00Z",
    }
    const minute = {
      ...bar(sessions[0].start, 101),
      observedAt: "2026-10-18T12:41:00Z",
    }
    expect(mergeMinuteCandles([history], [minute], 5, sessions)).toEqual([
      history,
    ])
    const forming = { ...history, observedAt: "2026-10-18T12:31:00Z" }
    expect(
      mergeMinuteCandles(
        [forming],
        [{ ...minute, observedAt: "2026-10-18T12:30:59Z" }],
        5,
        sessions
      )
    ).toEqual([forming])
  })
  it("updates only the current chart bar unless earlier history changes", () => {
    const a = bar(sessions[0].start),
      b = bar("2026-10-18T12:35:00.000Z")
    expect(chartUpdate([a, b], [a, { ...b, close: 103 }])).toEqual({
      replace: false,
      changed: [{ ...b, close: 103 }],
    })
    expect(chartUpdate([a, b], [{ ...a, close: 104 }, b]).replace).toBe(true)
    expect(chartUpdate([a, b], [a, b]).changed).toEqual([])
    expect(normalizeCandles([[a.time, 100, 110, 90, 100, 0]])[0].volume).toBe(0)
  })
})
describe("valuation freshness", () => {
  it("marks stale holdings valuations instead of treating cached prices as current", () => {
    const q = fixtureQuote(),
      account = {
        ...emptyAccount(),
        holdings: [{ key: q.key, quantity: 2, costPaise: 10000 }],
      }
    const now = Date.parse(q.receivedAt)
    expect(analytics(account, { [q.key]: q }, now).fresh).toBe(true)
    const result = analytics(account, { [q.key]: q }, now + 120000)
    expect(result.complete).toBe(true)
    expect(result.fresh).toBe(false)
    expect(result.valuationAt).toBe(q.asOf)
    expect(isCurrentQuote({ ...q, asOf: "bad" }, now)).toBe(false)
    expect(
      isCurrentQuote(
        { ...q, receivedAt: new Date(now + 60000).toISOString() },
        now
      )
    ).toBe(false)
  })
})
