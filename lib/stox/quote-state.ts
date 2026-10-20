import type { Quote } from "./domain"
import type { FeedState } from "./live"

/** Stream and REST responses can race, especially for unchanged/closed prices. */
export function mergeQuotes(
  current: Record<string, Quote>,
  incoming: Record<string, Quote>
): Record<string, Quote> {
  const result = { ...current }
  for (const [key, next] of Object.entries(incoming)) {
    const previous = current[key]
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
    result[key] = next
  }
  return result
}

export function quoteStatus(
  quote: Quote | undefined,
  state: FeedState
): string {
  if (!quote) return "Snapshot"
  if (state === "Market closed") return "Market closed"
  if (quote.delivery === "live") {
    if (state === "Live") return "Live price"
    if (state === "Reconnecting" || state === "Connecting") return state
  }
  return "Latest quote"
}
