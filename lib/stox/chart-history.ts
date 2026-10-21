import { normalizeCandles, type Candle, type TradingSession } from "./candles"

export const CHART_RANGES = [
  "1D",
  "1W",
  "1M",
  "3M",
  "6M",
  "1Y",
  "3Y",
  "5Y",
  "All",
] as const
export type ChartRange = (typeof CHART_RANGES)[number]
export const CHART_INTERVALS = {
  "1D": { interval: "1", label: "1 minute", timed: true },
  "1W": { interval: "5", label: "5 minutes", timed: true },
  "1M": { interval: "60", label: "1 hour", timed: true },
  "3M": { interval: "day", label: "Daily", timed: false },
  "6M": { interval: "day", label: "Daily", timed: false },
  "1Y": { interval: "day", label: "Daily", timed: false },
  "3Y": { interval: "day", label: "4 trading sessions", timed: false },
  "5Y": { interval: "day", label: "Weekly", timed: false },
  All: { interval: "day", label: "Daily", timed: false },
} as const

export function groupHistory(bars: Candle[], range: ChartRange): Candle[] {
  if (range !== "3Y" && range !== "5Y") return bars
  const groups = new Map<string, Candle[]>()
  bars.forEach((bar, index) => {
    const date = new Date(`${marketDate(bar.time)}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
    const key =
      range === "3Y" ? String(Math.floor(index / 4)) : date.toISOString()
    groups.set(key, [...(groups.get(key) ?? []), bar])
  })
  return [...groups.values()].map((rows) => ({
    ...rows.at(-1)!,
    periodStart: rows[0].time,
    rangeStartClose: bars[0].close,
    open: rows[0].open,
    high: Math.max(...rows.map((r) => r.high)),
    low: Math.min(...rows.map((r) => r.low)),
    volume: rows.every((r) => r.volume != null)
      ? rows.reduce((sum, r) => sum + r.volume!, 0)
      : null,
  }))
}
export const marketDate = (time: string | Date) =>
  new Date(time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })

type FetchCandles = (
  path: string
) => Promise<{ data?: { candles?: unknown[] } }>

/** Provider limits: minute requests <= one month; daily requests <= one decade. */
export async function fetchChartHistory(
  fetcher: FetchCandles,
  key: string,
  range: ChartRange,
  interval: string,
  now = new Date(),
  sessions: TradingSession[] = []
): Promise<Candle[]> {
  const encoded = encodeURIComponent(key),
    today = marketDate(now)
  const read = async (path: string) =>
    normalizeCandles((await fetcher(path)).data?.candles ?? [])
  if (range === "1D") {
    let bars = await read(
      `/v3/historical-candle/intraday/${encoded}/minutes/${interval}`
    )
    if (!bars.length) {
      const from = new Date(`${today}T00:00:00Z`)
      from.setUTCDate(from.getUTCDate() - 14)
      bars = await read(
        `/v3/historical-candle/${encoded}/minutes/${interval}/${today}/${marketDate(from)}`
      )
    }
    const session = bars.at(-1) ? marketDate(bars.at(-1)!.time) : null
    return bars.filter((bar) => marketDate(bar.time) === session)
  }
  const days = {
    "1W": 7,
    "1M": 31,
    "3M": 93,
    "6M": 186,
    "1Y": 366,
    "3Y": 1096,
    "5Y": 1827,
  }
  const from =
    range === "All"
      ? "2000-01-01"
      : marketDate(new Date(now.getTime() - days[range] * 86400000))
  if (range === "1W" || range === "1M") {
    const unit = range === "1W" ? "minutes/5" : "hours/1"
    const historical = await read(
      `/v3/historical-candle/${encoded}/${unit}/${today}/${from}`
    )
    const current = await read(
      `/v3/historical-candle/intraday/${encoded}/${unit}`
    )
    const duration = range === "1W" ? 5 * 60000 : 3600000
    return [
      ...new Map(
        [...historical, ...current].map((bar) => [bar.time, bar])
      ).values(),
    ]
      .filter(
        (bar) => marketDate(bar.time) >= from && marketDate(bar.time) <= today
      )
      .sort((a, b) => a.time.localeCompare(b.time))
      .map((bar) => ({
        ...bar,
        inProgress:
          Date.parse(bar.time) <= now.getTime() &&
          Date.parse(bar.time) + duration > now.getTime() &&
          sessions.some(
            (s) =>
              now.getTime() >= Date.parse(s.start) &&
              now.getTime() < Date.parse(s.end)
          ),
      }))
  }
  let end = today
  const bars: Candle[] = []
  while (end >= from) {
    // Nine-year chunks leave room for inclusive bounds and leap years.
    const start = new Date(`${end}T00:00:00Z`)
    start.setUTCFullYear(start.getUTCFullYear() - 9)
    const first = marketDate(start) > from ? marketDate(start) : from
    bars.push(
      ...(await read(`/v3/historical-candle/${encoded}/days/1/${end}/${first}`))
    )
    const previous = new Date(`${first}T00:00:00Z`)
    previous.setUTCDate(previous.getUTCDate() - 1)
    end = marketDate(previous)
  }
  return groupHistory(
    [...new Map(bars.map((bar) => [bar.time, bar])).values()].sort((a, b) =>
      a.time.localeCompare(b.time)
    ),
    range
  )
}
