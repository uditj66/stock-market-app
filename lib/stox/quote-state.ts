import type { Quote } from "./domain"
import type { FeedState } from "./live"

/** Stream and REST responses can race, especially for unchanged/closed prices. */
export function mergeQuotes(
  current: Record<string, Quote>,
  incoming: Record<string, Quote>
): Record<string, Quote> {
  if (!Object.keys(incoming).length) return current
  const result = { ...current }
  for (const [key, next] of Object.entries(incoming)) {
    if (
      next.key !== key ||
      !Number.isFinite(Date.parse(next.asOf)) ||
      !Number.isFinite(Date.parse(next.receivedAt)) ||
      (next.price !== null &&
        (typeof next.price !== "number" || !Number.isFinite(next.price)))
    )
      continue
    const previous = current[key]
    if (previous && !previous.cached && next.cached) continue
    if (!previous) {
      result[key] = next
      continue
    }
    const time = Date.parse(next.asOf) - Date.parse(previous.asOf)
    if (time < 0 || !Number.isFinite(time)) continue
    if (time === 0) {
      if (previous.delivery === "live" && next.delivery !== "live") continue
      if (
        previous.delivery === next.delivery &&
        Date.parse(next.receivedAt) < Date.parse(previous.receivedAt)
      )
        continue
    }
    if (JSON.stringify(previous) !== JSON.stringify(next)) result[key] = next
  }
  return Object.keys(result).length === Object.keys(current).length &&
    Object.keys(result).every((key) => result[key] === current[key])
    ? current
    : result
}

export function quoteStatus(
  quote: Quote | undefined,
  state: FeedState
): string {
  if (!quote) return "Snapshot"
  if (quote.cached) return "Cached quote"
  if (state === "Market closed") return "Market closed"
  if (quote.delivery === "live") {
    if (state === "Live") return "Live price"
    if (state === "Reconnecting" || state === "Connecting") return state
  }
  return "Latest quote"
}
