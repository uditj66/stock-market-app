import type { Candle, TradingSession } from "./candles"
import { CHART_INTERVALS, marketDate, type ChartRange } from "./chart-history"

export function chartBaseline(
  candles: Candle[],
  range: ChartRange,
  previousClose?: number | null
) {
  const value =
    range === "1D"
      ? previousClose
      : (candles[0]?.rangeStartClose ?? candles[0]?.close)
  return value != null && Number.isFinite(value) ? value : null
}

/** Only time slots: never manufacture a price for missing or future minutes. */
export function sessionTimeline(
  candles: Candle[],
  sessions: TradingSession[],
  minutes = 1
) {
  const date = candles.at(-1)?.time
  if (!date || !Number.isInteger(minutes) || minutes < 1) return []
  const matching = sessions.filter(
    (s) => marketDate(s.start) === marketDate(date)
  )
  const times = new Set<number>()
  for (const session of matching) {
    const start = Date.parse(session.start),
      end = Date.parse(session.end)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      continue
    for (let time = start; time < end; time += minutes * 60000)
      times.add(time / 1000)
    times.add(end / 1000)
  }
  return [...times].sort((a, b) => a - b)
}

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
