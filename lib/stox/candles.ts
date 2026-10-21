export type Candle = {
  time: string
  open: number
  high: number
  low: number
  close: number
  volume: number | null
  observedAt?: string
  periodStart?: string
  inProgress?: boolean
  rangeStartClose?: number
}
export type TradingSession = { start: string; end: string }
export function normalizeCandles(rows: unknown[]): Candle[] {
  const result = new Map<string, Candle>()
  for (const r of rows) {
    if (
      !Array.isArray(r) ||
      typeof r[0] !== "string" ||
      !Number.isFinite(Date.parse(r[0])) ||
      ![r[1], r[2], r[3], r[4]].every(
        (v) => typeof v === "number" && Number.isFinite(v)
      ) ||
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
export function candleBucket(
  time: string,
  minutes: number,
  sessions: TradingSession[] = []
): string | null {
  const ms = Date.parse(time),
    session = sessions.find(
      (s) => ms >= Date.parse(s.start) && ms < Date.parse(s.end)
    )
  if (
    !Number.isFinite(ms) ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    !session
  )
    return null
  const start = Date.parse(session.start)
  return new Date(
    start + Math.floor((ms - start) / (minutes * 60000)) * minutes * 60000
  ).toISOString()
}
export function mergeMinuteCandles(
  history: Candle[],
  minutes: Candle[],
  interval: number,
  sessions: TradingSession[] = []
): Candle[] {
  const result = new Map(history.map((c) => [c.time, { ...c }]))
  const groups = new Map<string, Candle[]>()
  for (const c of new Map(minutes.map((c) => [c.time, c])).values()) {
    const time = candleBucket(c.time, interval, sessions)
    if (time) groups.set(time, [...(groups.get(time) ?? []), c])
  }
  for (const [time, rows] of groups) {
    rows.sort((a, b) => a.time.localeCompare(b.time))
    const prior = result.get(time),
      first = rows[0],
      last = rows.at(-1)!
    if (!prior && first.time !== time) continue
    const baseline = prior?.observedAt ? Date.parse(prior.observedAt) : null
    if (baseline != null && Date.parse(time) + interval * 60000 <= baseline)
      continue
    if (
      baseline != null &&
      (!last.observedAt || Date.parse(last.observedAt) <= baseline)
    )
      continue
    const contiguous =
      first.time === time &&
      rows.every((c, n) => Date.parse(c.time) === Date.parse(time) + n * 60000)
    result.set(time, {
      time,
      open: prior?.open ?? first.open,
      high: Math.max(prior?.high ?? -Infinity, ...rows.map((c) => c.high)),
      low: Math.min(prior?.low ?? Infinity, ...rows.map((c) => c.low)),
      close: last.close,
      volume:
        contiguous && rows.every((c) => c.volume != null)
          ? rows.reduce((v, c) => v + c.volume!, 0)
          : null,
      observedAt: last.observedAt ?? prior?.observedAt,
    })
  }
  return [...result.values()].sort((a, b) => a.time.localeCompare(b.time))
}
