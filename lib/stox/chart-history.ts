import { normalizeCandles, type Candle } from "./candles"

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
  now = new Date()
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
  return [...new Map(bars.map((bar) => [bar.time, bar])).values()].sort(
    (a, b) => a.time.localeCompare(b.time)
  )
}
