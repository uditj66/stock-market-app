import { describe, it, expect, vi } from "vitest"
import {
  fetchChartHistory,
  marketDate,
  CHART_RANGES,
  groupHistory,
} from "../lib/stox/chart-history"

const bar = (time: string, close = 100) => [time, 100, 110, 90, close, 0]
const now = new Date("2026-10-20T12:00:00Z")

describe("chart history", () => {
  it("retains intraday bars after close without fetching a fallback", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      data: { candles: [bar("2026-10-20T09:15:00+05:30")] },
    })
    const bars = await fetchChartHistory(fetcher, "NSE_EQ|TEST", "1D", "1", now)
    expect(bars).toHaveLength(1)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toContain("NSE_EQ%7CTEST/minutes/1")
  })
  it.each(["2026-10-20T12:00:00Z", "2026-10-18T12:00:00Z"])(
    "uses the latest actual session on holidays/weekends at %s",
    async (at) => {
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce({ data: { candles: [] } })
        .mockResolvedValueOnce({
          data: {
            candles: [
              bar("2026-10-16T09:20:00+05:30"),
              bar("2026-10-15T09:15:00+05:30"),
              bar("2026-10-16T09:15:00+05:30"),
            ],
          },
        })
      const bars = await fetchChartHistory(
        fetcher,
        "test",
        "1D",
        "5",
        new Date(at)
      )
      expect(bars).toHaveLength(2)
      expect(bars.every((c) => marketDate(c.time) === "2026-10-16")).toBe(true)
      expect(bars[0].time < bars[1].time).toBe(true)
      expect(fetcher.mock.calls[1][0]).toContain("/minutes/5/")
    }
  )
  it("returns empty data honestly and propagates provider errors", async () => {
    expect(
      await fetchChartHistory(
        async () => ({ data: { candles: [] } }),
        "test",
        "1D",
        "15",
        now
      )
    ).toEqual([])
    await expect(
      fetchChartHistory(
        async () => {
          throw new Error("Token expired")
        },
        "test",
        "1D",
        "5",
        now
      )
    ).rejects.toThrow("Token expired")
  })
  it("fetches all history back to provider availability in bounded daily chunks", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      data: { candles: [bar("2020-01-01T00:00:00+05:30")] },
    })
    const bars = await fetchChartHistory(fetcher, "test", "All", "day", now)
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[2][0]).toMatch(/\/2008-10-18\/2000-01-01$/)
    expect(bars).toHaveLength(1)
  })
  it.each(CHART_RANGES.filter((r) => !["1D", "All", "1W", "1M"].includes(r)))(
    "supports %s with daily candles",
    async (range) => {
      const fetcher = vi.fn().mockResolvedValue({ data: { candles: [] } })
      await fetchChartHistory(fetcher, "test", range, "day", now)
      expect(fetcher.mock.calls[0][0]).toContain("/days/1/2026-10-20/")
    }
  )
  it.each([
    ["1W", "minutes/5"],
    ["1M", "hours/1"],
  ] as const)("fetches %s and merges current session", async (range, unit) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          candles: [
            bar("2026-10-19T09:15:00+05:30"),
            bar("2026-10-20T09:15:00+05:30"),
          ],
        },
      })
      .mockResolvedValueOnce({
        data: { candles: [bar("2026-10-20T09:15:00+05:30", 105)] },
      })
    const rows = await fetchChartHistory(fetcher, "test", range, "day", now)
    expect(fetcher.mock.calls[0][0]).toContain(`/${unit}/2026-10-20/`)
    expect(fetcher.mock.calls[1][0]).toBe(
      `/v3/historical-candle/intraday/test/${unit}`
    )
    expect(rows).toHaveLength(2)
    expect(rows[1].close).toBe(105)
    expect(rows[1].inProgress).toBe(false)
  })
  it("marks unfinished intraday candles", async () => {
    const rows = await fetchChartHistory(
      async () => ({ data: { candles: [bar("2026-10-20T09:15:00+05:30")] } }),
      "test",
      "1W",
      "5",
      new Date("2026-10-20T09:17:00+05:30"),
      [{ start: "2026-10-20T09:15:00+05:30", end: "2026-10-20T15:30:00+05:30" }]
    )
    expect(rows[0].inProgress).toBe(true)
  })
  it("groups four sessions and retains an incomplete final group", () => {
    const rows = Array.from({ length: 6 }, (_, n) => ({
      time: `2026-10-${12 + n}T00:00:00+05:30`,
      open: 100 + n,
      high: 120 + n,
      low: 90 - n,
      close: 110 + n,
      volume: n === 5 ? null : 10,
    }))
    const grouped = groupHistory(rows, "3Y")
    expect(grouped).toHaveLength(2)
    expect(grouped[0]).toMatchObject({
      open: 100,
      high: 123,
      low: 87,
      close: 113,
      volume: 40,
      time: rows[3].time,
      periodStart: rows[0].time,
      rangeStartClose: 110,
    })
    expect(grouped[1].volume).toBeNull()
    expect(grouped[1].close).toBe(115)
  })
  it("does not label a final short hourly candle as in progress after the session ends", async () => {
    const rows = await fetchChartHistory(
      async () => ({ data: { candles: [bar("2026-10-20T15:15:00+05:30")] } }),
      "test",
      "1M",
      "60",
      new Date("2026-10-20T15:35:00+05:30"),
      [{ start: "2026-10-20T09:15:00+05:30", end: "2026-10-20T15:30:00+05:30" }]
    )
    expect(rows[0].inProgress).toBe(false)
  })
  it("groups by IST calendar week including shortened weeks", () => {
    const rows = ["2026-10-16", "2026-10-19", "2026-10-21"].map((date, n) => ({
      time: `${date}T00:00:00+05:30`,
      open: 100,
      high: 110,
      low: 90,
      close: 100 + n,
      volume: 1,
    }))
    const grouped = groupHistory(rows, "5Y")
    expect(grouped).toHaveLength(2)
    expect(grouped[1]).toMatchObject({
      close: 102,
      volume: 2,
      time: rows[2].time,
      periodStart: rows[1].time,
    })
  })
})
