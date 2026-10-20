import type { Quote } from "./domain"
import type { Instrument } from "./catalogue"
import type { Candle } from "./candles"
export type FeedState =
  | "Connecting"
  | "Live"
  | "Reconnecting"
  | "Snapshot"
  | "Market closed"
  | "Authentication required"
  | "Provider authentication required"
export type LiveMessage = {
  state: FeedState
  quotes?: Record<string, Quote>
  candles?: Record<string, Candle[]>
  rankings?: Instrument[]
  covered?: number
  total?: number
  asOf?: string
  reason?: string
  code?:
    | "PROVIDER_AUTH"
    | "USER_AUTH"
    | "CAPACITY"
    | "INVALID_INPUT"
    | "MEMBERSHIP_UNAVAILABLE"
  priceState?: FeedState
  epoch?: number
  heartbeatAt?: string
  sessions?: Record<string, { status: string; asOf: string }>
}
export function rankLive<T extends { key: string; symbol: string }>(
  members: T[],
  quotes: Record<string, Quote>,
  sort: string
): T[] {
  return members
    .filter(
      (i) =>
        quotes[i.key]?.verifiedTime &&
        (sort === "volume"
          ? quotes[i.key].volume != null
          : quotes[i.key].changePct != null &&
            (sort === "gainers"
              ? quotes[i.key].changePct! > 0
              : quotes[i.key].changePct! < 0))
    )
    .sort((a, b) => {
      const x = quotes[a.key],
        y = quotes[b.key]
      return (
        (sort === "volume"
          ? y.volume! - x.volume!
          : sort === "losers"
            ? x.changePct! - y.changePct!
            : y.changePct! - x.changePct!) ||
        a.symbol.localeCompare(b.symbol) ||
        a.key.localeCompare(b.key)
      )
    })
}
