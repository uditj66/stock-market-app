import { describe, expect, it } from "vitest"
import { chartDataPage, chartDataTime } from "../lib/stox/chart-table"
describe("accessible chart data paging", () => {
  it("keeps a bounded chronological page without changing the loaded data", () => {
    const rows = Array.from({ length: 61 }, (_, n) => n)
    expect(chartDataPage(rows, 2)).toMatchObject({
      page: 2,
      pages: 3,
      start: 26,
      end: 50,
      rows: rows.slice(25, 50),
    })
    expect(chartDataPage(rows, 99)).toMatchObject({
      page: 3,
      start: 51,
      end: 61,
    })
    expect(chartDataPage([], 0)).toMatchObject({
      page: 1,
      pages: 1,
      start: 0,
      end: 0,
      rows: [],
    })
    expect(chartDataPage(rows, NaN).page).toBe(1)
    expect(rows).toEqual(Array.from({ length: 61 }, (_, n) => n))
  })
  it("labels provider dates in IST and does not invent invalid dates", () => {
    expect(chartDataTime("2026-10-20T03:45:00Z")).toContain("09:15")
    expect(chartDataTime("invalid")).toBe("Not available")
  })
})
