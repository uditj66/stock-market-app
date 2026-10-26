/** Display defaults only. The authoritative catalogue lives in PostgreSQL. */
export interface Instrument {
  key: string
  symbol: string
  name: string
  shortName: string | null
  exchange: "NSE" | "BSE"
  isin: string | null
  kind: "equity" | "etf" | "index"
  classification: string
  lotSize: number
  status: "active" | "inactive" | "suspended"
  importedAt: string
  sector: string | null
}
export type Fundamentals = {
  isin: string
  description: string | null
  sector: string | null
  pe: number | null
  pb: number | null
  roe: number | null
  roce: number | null
  sectorPe?: number | null
  ratiosAt: string | null
  profileAt: string | null
  ratiosStatus: string
  profileStatus: string
}
export type ScreenRow = Instrument & {
  price: number | null
  changePct: number | null
  volume: number | null
  asOf: string | null
  pe: number | null
  pb: number | null
  roe: number | null
  roce: number | null
  ratiosAt: string | null
}
export type Coverage = {
  catalogueAt: string | null
  activeListings: number
  snapshotAt: string | null
  snapshotStartedAt: string | null
  snapshotId: string | null
  priced: number
  snapshotListings: number
  fundamentalsCompanies: number
  fundamentalsReady: number
  sectors: string[]
}
export type PageResult<T> = {
  ranking?: {
    mode: "snapshot"
    asOf: string | null
    universe: string
    membershipAt: string | null
    source: string | null
  }
  data: T[]
  total: number
  page: number
  pageSize: number
  coverage: Coverage
}
export const stockUrl = (i: Pick<Instrument, "key">) =>
  `/stocks/${encodeURIComponent(i.key)}`
export const INDEX_KEYS = [
  "NSE_INDEX|Nifty 50",
  "BSE_INDEX|SENSEX",
  "NSE_INDEX|Nifty Bank",
]
