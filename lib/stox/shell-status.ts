import type { Quote } from "./domain"
import type { FeedState } from "./live"
import { MARKET } from "./market-config"
import { isCurrentQuote } from "./quote-freshness"

/** Display state only; reuse provider timestamps and existing freshness rules. */
export function shellStatus(
  quotes: Record<string, Quote>,
  sessions: Record<string, { status: string; asOf: string } | null>,
  feedState: FeedState,
  now: number
) {
  let latest: Quote | undefined
  let live = false
  for (const quote of Object.values(quotes)) {
    if (
      Number.isFinite(Date.parse(quote.asOf)) &&
      Number.isFinite(Date.parse(quote.receivedAt)) &&
      (!latest || Date.parse(quote.receivedAt) > Date.parse(latest.receivedAt))
    )
      latest = quote
    if (quote.delivery === "live" && isCurrentQuote(quote, now)) live = true
  }
  const exchanges = ["NSE", "BSE"].map((exchange) => sessions[exchange])
  const current = exchanges.filter(
    (session) =>
      session &&
      Number.isFinite(Date.parse(session.asOf)) &&
      now - Date.parse(session.asOf) <= MARKET.snapshotPollMs &&
      Date.parse(session.asOf) <= now + MARKET.futureQuoteMaxMs
  )
  const closed =
    current.length === exchanges.length &&
    current.every(
      (session) =>
        session &&
        ["CLOSED", "NORMAL_CLOSE", "NORMAL_CLOSED"].includes(session.status)
    )
  const open = current.some((session) => session?.status === "NORMAL_OPEN")
  return {
    label: closed
      ? "Market closed"
      : open && feedState === "Live" && live
        ? "Live"
        : "Snapshot",
    observedAt: latest?.asOf,
    receivedAt: latest?.receivedAt,
    sessionAt: current[0]?.asOf,
  }
}
