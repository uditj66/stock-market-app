import { describe, it, expect, vi } from "vitest"
import {
  fetchChartHistory,
  marketDate,
  CHART_RANGES,
} from "../lib/stox/chart-history"

const bar = (time: string, close = 100) => [time, 100, 110, 90, close, 0]
const now = new Date("2026-10-20T12:00:00Z")

describe("chart history", () => {
  it("retains intraday bars after close without fetching a fallback", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue({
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
    const fetcher = vi
      .fn()
      .mockResolvedValue({
        data: { candles: [bar("2020-01-01T00:00:00+05:30")] },
      })
    const bars = await fetchChartHistory(fetcher, "test", "All", "day", now)
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[2][0]).toMatch(/\/2008-10-18\/2000-01-01$/)
    expect(bars).toHaveLength(1)
  })
  it.each(CHART_RANGES.filter((r) => r !== "1D" && r !== "All"))(
    "supports %s with daily candles",
    async (range) => {
      const fetcher = vi.fn().mockResolvedValue({ data: { candles: [] } })
      await fetchChartHistory(fetcher, "test", range, "day", now)
      expect(fetcher.mock.calls[0][0]).toContain("/days/1/2026-10-20/")
    }
  )
})
