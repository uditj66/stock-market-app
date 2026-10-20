export type Candle = {
  time: string
  open: number
  high: number
  low: number
  close: number
  volume: number | null
}
export function normalizeCandles(rows: unknown[]): Candle[] {
  const result = new Map<string, Candle>()
  for (const r of rows) {
    if (
      !Array.isArray(r) ||
      typeof r[0] !== "string" ||
      !Number.isFinite(Date.parse(r[0])) ||
      !r
        .slice(1, 5)
        .every((v) => typeof v === "number" && Number.isFinite(v)) ||
      r.length < 5
    )
      continue
    const [, open, high, low, close, volume] = r
    if (
      low > Math.min(open, close) ||
      high < Math.max(open, close) ||
      low > high
    )
      continue
    const time = new Date(r[0]).toISOString()
    result.set(time, {
      time,
      open,
      high,
      low,
      close,
      volume:
        typeof volume === "number" && Number.isFinite(volume) && volume >= 0
          ? volume
          : null,
    })
  }
  return [...result.values()].sort((a, b) => a.time.localeCompare(b.time))
}
// Intraday buckets are anchored at the Indian cash-market open (09:15 IST).
export function candleBucket(time: string, minutes: number): string | null {
  const ms = Date.parse(time),
    day = new Date(ms + 330 * 60000)
  const minute = day.getUTCHours() * 60 + day.getUTCMinutes()
  if (
    !Number.isFinite(ms) ||
    [0, 6].includes(day.getUTCDay()) ||
    minute < 555 ||
    minute >= 930
  )
    return null
  const start = Date.UTC(
    day.getUTCFullYear(),
    day.getUTCMonth(),
    day.getUTCDate(),
    3,
    45
  )
  return new Date(
    start + Math.floor((ms - start) / (minutes * 60000)) * minutes * 60000
  ).toISOString()
}
export function mergeMinuteCandles(
  history: Candle[],
  minutes: Candle[],
  interval: number
): Candle[] {
  const result = new Map(history.map((c) => [c.time, { ...c }]))
  const groups = new Map<string, Candle[]>()
  for (const c of minutes) {
    const time = candleBucket(c.time, interval)
    if (time) groups.set(time, [...(groups.get(time) ?? []), c])
  }
  for (const [time, rows] of groups) {
    rows.sort((a, b) => a.time.localeCompare(b.time))
    const prior = result.get(time),
      first = rows[0],
      last = rows.at(-1)!
    if (!prior && first.time !== time) continue
    result.set(time, {
      time,
      open: prior?.open ?? first.open,
      high: Math.max(prior?.high ?? -Infinity, ...rows.map((c) => c.high)),
      low: Math.min(prior?.low ?? Infinity, ...rows.map((c) => c.low)),
      close: last.close,
      volume:
        first.time === time && rows.every((c) => c.volume != null)
          ? rows.reduce((v, c) => v + c.volume!, 0)
          : null,
    })
  }
  return [...result.values()].sort((a, b) => a.time.localeCompare(b.time))
}
