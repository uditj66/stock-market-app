/** Operational defaults only. Prices and memberships come from providers. */
export const MARKET = Object.freeze({
  quoteBatch: 100,
  visibleLimit: 200,
  fullFeedLimit: 2000,
  heartbeatMs: 15000,
  staleConnectionMs: 45000,
  retryMaxMs: 30000,
  quotePollMs: 10000,
  retryPollMaxMs: 120000,
  accountPollMs: 300000,
  snapshotPollMs: 60000,
  candlePollMs: 60000,
  historyTtlSeconds: 3600,
  quoteReceivedMaxMs: 15000,
  quoteObservedMaxMs: 60000,
  futureQuoteMaxMs: 10000,
  membershipTtlMs: 300000,
  maxMinuteBars: 400,
  ranges: {
    "1D": 1,
    "1W": 7,
    "1M": 31,
    "3M": 93,
    "6M": 186,
    "1Y": 366,
    "3Y": 1096,
    "5Y": 1827,
  },
})
export function fullFeedLimit(value: string | undefined): number {
  if (value === undefined || value === "") return MARKET.fullFeedLimit
  const limit = Number(value)
  if (!Number.isInteger(limit) || limit < 1 || limit > MARKET.fullFeedLimit)
    throw new Error("LIVE_FEED_FULL_LIMIT must be an integer from 1 to 2000")
  return limit
}
