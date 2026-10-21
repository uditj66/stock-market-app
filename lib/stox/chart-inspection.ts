import type { Candle } from "./candles"
import { CHART_INTERVALS, type ChartRange } from "./chart-history"

export function chartChange(price: number, baseline: number) {
  const change = price - baseline
  return { change, percent: baseline === 0 ? null : (change / baseline) * 100 }
}

export function chartDate(candle: Candle, range: ChartRange) {
  const format = (time: string) =>
    new Date(time).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(CHART_INTERVALS[range].timed
        ? { hour: "2-digit", minute: "2-digit" }
        : {}),
    })
  return `${candle.periodStart ? `${format(candle.periodStart)} – ` : ""}${format(candle.time)}${CHART_INTERVALS[range].timed ? " IST" : ""}${candle.inProgress ? " · In progress" : ""}`
}
