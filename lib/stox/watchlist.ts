import type { Instrument } from "./catalogue"
import type { Quote } from "./domain"
import { displayName } from "./format"

export type WatchlistSort = "name" | "price" | "change"

export function sortWatchlist(
  keys: string[],
  sort: WatchlistSort,
  instruments: Record<string, Instrument>,
  quotes: Record<string, Quote>
) {
  const name = (key: string) =>
    instruments[key] ? displayName(instruments[key].name) : key
  return [...keys].sort((a, b) => {
    if (sort !== "name") {
      const field = sort === "price" ? "price" : "changePct"
      const x = quotes[a]?.[field],
        y = quotes[b]?.[field]
      const hasX = x != null && Number.isFinite(x),
        hasY = y != null && Number.isFinite(y)
      if (hasX !== hasY) return hasX ? -1 : 1
      if (hasX && hasY && x !== y) return y - x
    }
    return name(a).localeCompare(name(b), "en-IN") || a.localeCompare(b)
  })
}
