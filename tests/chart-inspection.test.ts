import { expect, it } from "vitest"
import {
  chartBaseline,
  chartChange,
  chartDate,
  sessionTimeline,
} from "../lib/stox/chart-inspection"
const candle = {
  time: "2026-10-20T04:00:00Z",
  open: 100,
  high: 110,
  low: 90,
  close: 105,
  volume: null,
}
it("calculates gains and losses without dividing by zero", () => {
  expect(chartChange(110, 100)).toEqual({ change: 10, percent: 10 })
  expect(chartChange(90, 100)).toEqual({ change: -10, percent: -10 })
  expect(chartChange(10, 0)).toEqual({ change: 10, percent: null })
})
it("formats intraday IST dates and grouped closing session spans", () => {
  expect(chartDate({ ...candle, inProgress: true }, "1W")).toMatch(
    /9:30.*IST.*In progress/
  )
  const text = chartDate(
    { ...candle, periodStart: "2026-10-16T00:00:00+05:30" },
    "5Y"
  )
  expect(text).toContain("16 Oct 2026")
  expect(text).toContain("20 Oct 2026")
  expect(text).not.toContain("IST")
})

it("uses matching day reference only and preserves underlying grouped baselines", () => {
  expect(chartBaseline([candle], "1D")).toBeNull()
  expect(chartBaseline([candle], "1D", 100)).toBe(100)
  expect(chartBaseline([candle], "1D", 0)).toBe(0)
  expect(chartBaseline([candle], "1D", NaN)).toBeNull()
  expect(chartBaseline([], "1Y")).toBeNull()
  expect(chartBaseline([candle], "1Y", 999)).toBe(105)
  expect(chartBaseline([{ ...candle, rangeStartClose: 80 }], "3Y")).toBe(80)
  expect(chartChange(100, 100)).toEqual({ change: 0, percent: 0 })
})
it("reserves the entire displayed session without creating prices", () => {
  const sessions = [
    { start: "2026-10-20T03:45:00Z", end: "2026-10-20T10:00:00Z" },
  ]
  const times = sessionTimeline([candle], sessions)
  expect(times).toHaveLength(376)
  expect(times[0]).toBe(Date.parse(sessions[0].start) / 1000)
  expect(times.at(-1)).toBe(Date.parse(sessions[0].end) / 1000)
  expect(times.every((t) => typeof t === "number")).toBe(true)
  expect(sessionTimeline([candle], sessions, 60)).toHaveLength(8)
  expect(sessionTimeline([candle], [])).toEqual([])
  expect(sessionTimeline([], sessions)).toEqual([])
  expect(sessionTimeline([candle], sessions, 0)).toEqual([])
  expect(
    sessionTimeline(
      [candle],
      [{ start: "2026-10-21T03:45:00Z", end: "2026-10-21T10:00:00Z" }]
    )
  ).toEqual([])
})
it("supports special session hours and gaps between multiple sessions", () => {
  const times = sessionTimeline(
    [candle],
    [
      { start: "2026-10-20T12:30:00Z", end: "2026-10-20T12:35:00Z" },
      { start: "2026-10-20T13:00:00Z", end: "2026-10-20T13:02:00Z" },
    ]
  )
  expect(times).toHaveLength(9)
  expect(times).not.toContain(Date.parse("2026-10-20T12:40:00Z") / 1000)
})
