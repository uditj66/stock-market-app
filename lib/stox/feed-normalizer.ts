import { finite, type Quote } from "./domain"
import { normalizeCandles } from "./candles"
type Ltpc = { ltp?: number; cp?: number; ltt?: string | number }
export type RawFeed = {
  ltpc?: Ltpc
  fullFeed?: { marketFF?: Full; indexFF?: Full }
}
type Full = {
  ltpc?: Ltpc
  vtt?: string | number
  marketOHLC?: {
    ohlc?: {
      interval?: string
      open?: number
      high?: number
      low?: number
      close?: number
      ts?: string | number
      vol?: string | number
    }[]
  }
}
export function feedCandles(
  feed: RawFeed,
  observedAt = new Date().toISOString()
) {
  const full = feed.fullFeed?.marketFF ?? feed.fullFeed?.indexFF
  return normalizeCandles(
    (full?.marketOHLC?.ohlc ?? [])
      .filter((c) => c.interval === "I1" && Number(c.ts) > 0)
      .map((c) => [
        new Date(Number(c.ts)).toISOString(),
        c.open,
        c.high,
        c.low,
        c.close,
        c.vol == null ? null : Number(c.vol),
      ])
  ).map((c) => ({ ...c, observedAt }))
}
export function normalizeFeed(
  key: string,
  feed: RawFeed,
  receivedAt: string
): Quote | null {
  const full = feed.fullFeed?.marketFF ?? feed.fullFeed?.indexFF,
    l = full?.ltpc ?? feed.ltpc
  const price = finite(l?.ltp),
    close = finite(l?.cp),
    ts = Number(l?.ltt)
  if (
    price == null ||
    !Number.isFinite(ts) ||
    ts <= 0 ||
    ts > Date.parse(receivedAt) + 60000
  )
    return null
  const day = full?.marketOHLC?.ohlc?.find((c) => c.interval === "1d")
  const change = close != null ? price - close : null
  return {
    key,
    price,
    close,
    change,
    changePct: change != null && close ? (change / close) * 100 : null,
    open: finite(day?.open),
    high: finite(day?.high),
    low: finite(day?.low),
    volume:
      full?.vtt != null && Number.isFinite(Number(full.vtt))
        ? Number(full.vtt)
        : null,
    weekHigh: null,
    weekLow: null,
    lowerCircuit: null,
    upperCircuit: null,
    asOf: new Date(ts).toISOString(),
    receivedAt,
    source: "upstox",
    verifiedTime: true,
    delivery: "live",
  }
}
