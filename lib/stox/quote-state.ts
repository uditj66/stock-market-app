import type { Quote } from "./domain"
import type { FeedState } from "./live"

const sessionDate = (time: string) =>
  new Date(time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })

/** REST-only metadata survives partial ticks, but circuit bands belong to one session. */
function withMetadata(previous: Quote, next: Quote): Quote {
  const sameSession = sessionDate(previous.asOf) === sessionDate(next.asOf)
  const merged = {
    ...next,
    weekHigh: next.weekHigh ?? previous.weekHigh,
    weekLow: next.weekLow ?? previous.weekLow,
    lowerCircuit:
      next.lowerCircuit ?? (sameSession ? previous.lowerCircuit : null) ?? null,
    upperCircuit:
      next.upperCircuit ?? (sameSession ? previous.upperCircuit : null) ?? null,
  }
  return merged.weekHigh === next.weekHigh &&
    merged.weekLow === next.weekLow &&
    merged.lowerCircuit === next.lowerCircuit &&
    merged.upperCircuit === next.upperCircuit
    ? next
    : merged
}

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
    if (!Number.isFinite(time)) continue
    if (time < 0) {
      // REST may finish after a newer tick. Fill missing metadata, never roll back the tick.
      if (
        next.delivery !== "live" &&
        !next.cached &&
        sessionDate(previous.asOf) === sessionDate(next.asOf) &&
        Date.parse(next.receivedAt) >= Date.parse(previous.receivedAt)
      ) {
        const enriched = withMetadata(next, previous)
        if (JSON.stringify(previous) !== JSON.stringify(enriched))
          result[key] = enriched
      }
      continue
    }
    if (time === 0) {
      if (previous.delivery === "live" && next.delivery !== "live") {
        // An equal-time REST response can enrich a tick without removing its live marker.
        const enriched = withMetadata(next, previous)
        if (JSON.stringify(previous) !== JSON.stringify(enriched))
          result[key] = enriched
        continue
      }
      if (
        previous.delivery === next.delivery &&
        Date.parse(next.receivedAt) < Date.parse(previous.receivedAt)
      )
        continue
    }
    const merged = withMetadata(previous, next)
    if (JSON.stringify(previous) !== JSON.stringify(merged))
      result[key] = merged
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
