import { parseTimestamp } from "./instrument-data"
import { isCurrentQuote } from "./quote-freshness"
import { formatCurrency, formatPercent } from "./format"

export type Quote = {
  cached?: boolean
  delivery?: "live"
  key: string
  price: number | null
  change: number | null
  changePct: number | null
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  volume: number | null
  weekHigh: number | null
  weekLow: number | null
  lowerCircuit?: number | null
  upperCircuit?: number | null
  asOf: string
  receivedAt: string
  source: "upstox"
  verifiedTime: boolean
}
export type Point = { time: string; value: number }
export type Holding = {
  key: string
  quantity: number
  costPaise: number
  reservedQuantity?: number
}
export type PaperOrder = {
  orderVersion?: number
  matchAfterAt?: string
  id: string
  key: string
  side: "buy" | "sell"
  orderType: "market" | "limit"
  quantity: number
  limitPricePaise: number | null
  status: "open" | "filled" | "cancelled" | "rejected"
  createdAt: string
  updatedAt: string
  pricePaise: number | null
  quoteAt: string | null
  reason: string | null
}
export type OrderNotification = {
  id: string
  orderId: string
  kind: "placed" | "cancelled" | "executed" | "modified" | "rejected"
  createdAt: string
  readAt: string | null
  details: {
    symbol: string
    name: string
    exchange: string
    order: PaperOrder
    previous: PaperOrder | null
  }
}
export type NotificationPage = {
  data: OrderNotification[]
  unreadCount: number
  nextCursor: string | null
  throughId: string | null
}
export type Trade = {
  id: string
  key: string
  side: "buy" | "sell"
  quantity: number
  pricePaise: number
  realisedPaise: number
  createdAt: string
}
export type Account = {
  execution?: { state: string; lastDiscovery: number; lastMatch: number } | null
  revision?: number
  orders?: PaperOrder[]
  reservedCashPaise?: number
  availableCashPaise?: number
  cashPaise: number
  initialPaise: number
  holdings: Holding[]
  trades: Trade[]
  snapshots: Point[]
  watchlist: string[]
}
export const money = formatCurrency
export const percent = formatPercent
export const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

export function analytics(
  account: Account,
  quotes: Record<string, Quote>,
  now = Date.now()
) {
  let value = 0
  let complete = true
  let fresh = true
  let valuationAt: string | null = null
  const rows = account.holdings.map((h) => {
    const price = quotes[h.key]?.price
    const quote = quotes[h.key]
    if (!isCurrentQuote(quote, now)) fresh = false
    if (quote?.asOf && (!valuationAt || quote.asOf < valuationAt))
      valuationAt = quote.asOf
    if (price == null) complete = false
    const marketValue =
      price == null ? null : Math.round(price * 100) * h.quantity
    if (marketValue != null) value += marketValue
    return {
      ...h,
      marketValue,
      pnl: marketValue == null ? null : marketValue - h.costPaise,
    }
  })
  const cost = account.holdings.reduce((sum, h) => sum + h.costPaise, 0)
  return {
    rows,
    fresh,
    valuationAt,
    complete,
    invested: cost,
    value: complete ? value : null,
    total: complete ? value + account.cashPaise : null,
    unrealised: complete ? value - cost : null,
    realised: account.trades.reduce((sum, t) => sum + t.realisedPaise, 0),
    returnPct: complete
      ? ((value + account.cashPaise - account.initialPaise) /
          account.initialPaise) *
        100
      : null,
  }
}

export function normalizeHistory(candles: unknown[]): Point[] {
  const points = new Map<string, Point>()
  for (const row of candles) {
    if (
      !Array.isArray(row) ||
      typeof row[0] !== "string" ||
      finite(row[4]) == null ||
      !Number.isFinite(Date.parse(row[0]))
    )
      continue
    const time = new Date(row[0]).toISOString()
    points.set(time, { time, value: row[4] })
  }
  return [...points.values()].sort((a, b) => a.time.localeCompare(b.time))
}

export function normalizeQuotes(
  data: Record<string, Record<string, unknown>>,
  receivedAt = new Date().toISOString()
): Record<string, Quote> {
  return Object.fromEntries(
    Object.values(data)
      .filter((q) => typeof q.instrument_token === "string")
      .map((q) => {
        const ohlc = (q.ohlc ?? {}) as Record<string, unknown>
        const price = finite(q.last_price),
          netChange = finite(q.net_change),
          close =
            finite(q.prev_close_price) ??
            (price != null && netChange != null
              ? price - netChange
              : finite(ohlc.close))
        const change =
          netChange ?? (price != null && close != null ? price - close : null)
        const timestamp = parseTimestamp(q.timestamp) ?? receivedAt
        return [
          q.instrument_token,
          {
            key: q.instrument_token as string,
            price,
            change,
            changePct:
              change != null && close != null && close > 0
                ? (change / close) * 100
                : null,
            open: finite(ohlc.open),
            high: finite(ohlc.high),
            low: finite(ohlc.low),
            close,
            volume: finite(q.volume),
            weekHigh: finite(q.year_high) ?? finite(q.week_52_high),
            weekLow: finite(q.year_low) ?? finite(q.week_52_low),
            lowerCircuit: finite(q.lower_circuit_limit),
            upperCircuit: finite(q.upper_circuit_limit),
            asOf: Number.isFinite(Date.parse(timestamp))
              ? new Date(timestamp).toISOString()
              : receivedAt,
            receivedAt,
            source: "upstox" as const,
            verifiedTime: parseTimestamp(q.timestamp) != null,
          },
        ]
      })
  )
}
