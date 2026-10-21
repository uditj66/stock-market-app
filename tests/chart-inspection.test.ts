import { expect, it } from "vitest"
import { chartChange, chartDate } from "../lib/stox/chart-inspection"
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
