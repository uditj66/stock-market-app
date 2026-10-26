import type { Instrument } from "./catalogue"

export type DiscoveryResult<T> = {
  data: T[]
  fetchedAt: string
  asOf: string | null
  stale: boolean
}
export type NewsArticle = {
  headline: string
  summary: string
  url: string
  publishedAt: string
  instruments: string[]
  companies?: Pick<Instrument, "key" | "name" | "symbol">[]
}
export type MtfStock = {
  instrument: Instrument
  price: number | null
  changePct: number | null
  marginSaved: number | null
}
export type SectorTrend = {
  sector: string
  total: number
  priced: number
  gainers: number
  losers: number
  unchanged: number
  averageChange: number | null
}
export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null
export function articleUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  try {
    const url = new URL(value)
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null
    url.hash = ""
    return url.href
  } catch {
    return null
  }
}
export function normalizeNews(
  value: unknown,
  keys: string[],
  now = Date.now()
): NewsArticle[] {
  const raw = record(value).data
  if (!raw || typeof raw !== "object") throw new Error("Invalid news response")
  // The live API also returns a key-to-articles object (including {} for no news).
  const data = Array.isArray(raw) ? raw : [raw]
  const articles = new Map<string, NewsArticle>()
  for (const entry of data) {
    for (const [key, items] of Object.entries(record(entry))) {
      if (!keys.includes(key) || !Array.isArray(items)) continue
      for (const item of items) {
        const row = record(item),
          url = articleUrl(row.article_link)
        const published = finite(row.published_time)
        if (
          !url ||
          typeof row.heading !== "string" ||
          !row.heading.trim() ||
          published == null ||
          published > now + 60000 ||
          published < now - 7 * 86400000
        )
          continue
        const previous = articles.get(url)
        if (previous) {
          if (!previous.instruments.includes(key))
            previous.instruments.push(key)
        } else
          articles.set(url, {
            headline: row.heading.trim(),
            summary: typeof row.summary === "string" ? row.summary : "",
            url,
            publishedAt: new Date(published).toISOString(),
            instruments: [key],
          })
      }
    }
  }
  return [...articles.values()]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 20)
}
export function normalizeMtf(
  value: unknown,
  instruments: Instrument[]
): MtfStock[] {
  const data = record(record(value).data).smartlist
  if (!Array.isArray(data)) throw new Error("Invalid MTF response")
  const listed = new Map(
    instruments
      .filter((i) => i.status === "active" && i.kind === "equity")
      .map((i) => [i.key, i])
  )
  const seen = new Set<string>()
  return data
    .flatMap((item) => {
      const row = record(item),
        instrument = listed.get(String(row.instrument_key))
      if (!instrument || seen.has(instrument.key)) return []
      seen.add(instrument.key)
      const prices = record(row.price),
        price = finite(prices.actual_price),
        close = finite(prices.close_price)
      return [
        {
          instrument,
          price: price != null && price > 0 ? price : null,
          changePct:
            price != null && price > 0 && close != null && close > 0
              ? ((price - close) / close) * 100
              : null,
          marginSaved: finite(prices.margin_saved),
        },
      ]
    })
    .slice(0, 4)
}
