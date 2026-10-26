import type { Instrument, Coverage, Fundamentals } from "../lib/stox/catalogue"
import type { Account, Quote } from "../lib/stox/domain"
export const listing: Instrument = {
  key: "NSE_EQ|INE476A01022",
  symbol: "CANBK",
  name: "CANARA BANK",
  shortName: "Canara Bank",
  exchange: "NSE",
  isin: "INE476A01022",
  kind: "equity",
  classification: "EQ/NORMAL",
  lotSize: 1,
  status: "active",
  importedAt: "2026-10-19T02:15:00Z",
  sector: "Bank",
}
export const bseListing: Instrument = {
  ...listing,
  key: "BSE_EQ|INE476A01022",
  exchange: "BSE",
  classification: "A",
}
export const etf: Instrument = {
  ...listing,
  key: "NSE_EQ|INF204KB17I5",
  symbol: "GOLDBEES",
  name: "NIPPON GOLD ETF",
  isin: "INF204KB17I5",
  kind: "etf",
  sector: null,
}
export const indices: Instrument[] = [
  ["NSE_INDEX|Nifty 50", "NIFTY 50"],
  ["BSE_INDEX|SENSEX", "SENSEX"],
  ["NSE_INDEX|Nifty Bank", "BANK NIFTY"],
].map(([key, symbol]) => ({
  ...listing,
  key,
  symbol,
  name: symbol,
  exchange: key.startsWith("BSE") ? "BSE" : "NSE",
  isin: null,
  kind: "index",
  sector: null,
}))
export const listings: Instrument[] = [
  listing,
  bseListing,
  etf,
  ...Array.from({ length: 22 }, (_, n) => ({
    ...listing,
    key: `NSE_EQ|INE${String(n).padStart(3, "0")}A01010`,
    symbol: `TEST${n}`,
    name: `Research Company ${n}`,
  })),
  ...indices,
]
export function fixtureQuote(key = listing.key): Quote {
  const now = new Date().toISOString()
  return {
    key,
    price: 100,
    change: 2,
    changePct: 2,
    open: 98,
    high: 102,
    low: 97,
    close: 98,
    volume: 12345,
    weekHigh: null,
    weekLow: null,
    lowerCircuit: null,
    upperCircuit: null,
    asOf: now,
    receivedAt: now,
    source: "upstox",
    verifiedTime: true,
  }
}
export const emptyAccount = (): Account => ({
  cashPaise: 10000000,
  initialPaise: 10000000,
  holdings: [],
  trades: [],
  snapshots: [],
  watchlist: [],
})
export const company: Fundamentals = {
  isin: listing.isin!,
  description: "Canara Bank is an Indian banking company.",
  sector: "Bank",
  pe: 8,
  pb: 0.9,
  roe: 15,
  roce: 12,
  sectorPe: 12.6,
  ratiosAt: "2026-10-19T09:00:00Z",
  profileAt: "2026-10-19T09:00:00Z",
  ratiosStatus: "ready",
  profileStatus: "ready",
}
export const fixtureCoverage: Coverage = {
  catalogueAt: "2026-10-19T02:15:00Z",
  activeListings: 8864,
  snapshotAt: "2026-10-19T09:00:00Z",
  snapshotStartedAt: "2026-10-19T08:59:00Z",
  snapshotId: "fixture",
  priced: 8860,
  snapshotListings: 8864,
  fundamentalsCompanies: 5655,
  fundamentalsReady: 189,
  sectors: ["Bank"],
}
