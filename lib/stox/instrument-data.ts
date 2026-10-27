import type { Instrument } from "./catalogue"
type Raw = Record<string, unknown>
const NSE_EQUITY = new Set(["EQ", "BE", "BZ", "SM", "ST", "SZ"])
const BSE_EQUITY = new Set([
  "A",
  "B",
  "T",
  "X",
  "XT",
  "Z",
  "ZP",
  "P",
  "TS",
  "M",
  "MT",
])
export function normalizeInstrument(
  row: Raw,
  importedAt: string,
  status: Instrument["status"] = "active"
): Instrument | null {
  const segment = String(row.segment ?? ""),
    exchange = String(row.exchange ?? "")
  if (
    !["NSE", "BSE"].includes(exchange) ||
    !["NSE_EQ", "BSE_EQ", "NSE_INDEX", "BSE_INDEX"].includes(segment)
  )
    return null
  const key = String(row.instrument_key ?? ""),
    symbol = String(row.trading_symbol ?? ""),
    name = String(row.name ?? symbol)
  if (!key.startsWith(segment + "|") || !symbol || !name) return null
  const type = String(row.instrument_type ?? ""),
    isin = typeof row.isin === "string" ? row.isin : null
  let kind: Instrument["kind"]
  if (segment.endsWith("INDEX")) kind = "index"
  else if (type === "RR" && isin?.startsWith("INE")) kind = "reit"
  else if (
    isin?.startsWith("INF") &&
    /ETF|BEES|EXCHANGE TRADED/i.test(
      `${name} ${symbol} ${row.short_name ?? ""}`
    ) &&
    !["MF", "F", "G"].includes(type)
  )
    kind = "etf"
  else if (
    isin &&
    /^(INE|IN9)/.test(isin) &&
    (exchange === "NSE" ? NSE_EQUITY : BSE_EQUITY).has(type)
  )
    kind = "equity"
  else return null
  const lot = Number(row.lot_size)
  return {
    key,
    exchange: exchange as Instrument["exchange"],
    symbol,
    name,
    shortName: typeof row.short_name === "string" ? row.short_name : null,
    isin,
    kind,
    classification: `${type}${row.security_type ? `/${row.security_type}` : ""}`,
    lotSize: Number.isSafeInteger(lot) && lot > 0 ? lot : 0,
    status,
    importedAt,
    sector: null,
  }
}
export function buildCatalogue(
  active: Raw[],
  suspended: Raw[],
  at: string
): Instrument[] {
  const map = new Map<string, Instrument>()
  for (const row of suspended) {
    const item = normalizeInstrument(row, at, "suspended")
    if (item) map.set(item.key, item)
  }
  // BOD wins over suspended historical series sharing an active ISIN key.
  for (const row of active) {
    const item = normalizeInstrument(row, at)
    if (item) map.set(item.key, item)
  }
  const reitIsins = new Set(
    [...map.values()].filter((i) => i.kind === "reit").map((i) => i.isin)
  )
  return [...map.values()]
    .map((i) =>
      i.isin && reitIsins.has(i.isin) ? { ...i, kind: "reit" as const } : i
    )
    .sort((a, b) => a.key.localeCompare(b.key))
}
export function ratioNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null
  if (typeof raw !== "string") return null
  const text = raw.trim().replaceAll(",", "").replace(/%$/, "")
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}
export function normalizeRatios(rows: Raw[]) {
  const find = (name: string) =>
    ratioNumber(
      rows.find((r) => String(r.name).toUpperCase() === name)?.company_value
    )
  return {
    pe: find("P/E"),
    pb: find("P/B"),
    roe: find("ROE"),
    roce: find("ROCE"),
    sector_pe: ratioNumber(
      rows.find((r) => String(r.name).toUpperCase() === "P/E")?.sector_value
    ),
  }
}
export function parseTimestamp(raw: unknown): string | null {
  const value =
    typeof raw === "number" || (typeof raw === "string" && /^\d{13}$/.test(raw))
      ? Number(raw)
      : typeof raw === "string"
        ? Date.parse(raw)
        : NaN
  return Number.isFinite(value) && value > 0
    ? new Date(value).toISOString()
    : null
}
