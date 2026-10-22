import type { Quote } from "./domain"
import { MARKET } from "./market-config"
export function isCurrentQuote(quote: Quote | undefined, now = Date.now()) {
  return (
    !!quote &&
    !quote.cached &&
    quote.verifiedTime &&
    quote.price != null &&
    Number.isFinite(quote.price) &&
    quote.price > 0 &&
    Number.isFinite(Date.parse(quote.asOf)) &&
    Number.isFinite(Date.parse(quote.receivedAt)) &&
    now - Date.parse(quote.receivedAt) <= MARKET.quoteReceivedMaxMs &&
    now - Date.parse(quote.asOf) <= MARKET.quoteObservedMaxMs &&
    Date.parse(quote.asOf) <= now + MARKET.futureQuoteMaxMs &&
    Date.parse(quote.receivedAt) <= now + MARKET.futureQuoteMaxMs
  )
}
