import { randomUUID } from "node:crypto"
import { database, provider, AppError } from "./data-provider"
import { normalizeQuotes, normalizeHistory, type Quote } from "./domain"
import { normalizeCandles, type TradingSession } from "./candles"
import { MARKET } from "./market-config"
import type {
  Instrument,
  Fundamentals,
  Coverage,
  PageResult,
  ScreenRow,
} from "./catalogue"

export function instrumentFromRow(r: Record<string, unknown>): Instrument {
  return {
    key: r.instrument_key as string,
    symbol: r.symbol as string,
    name: r.name as string,
    shortName: r.short_name as string | null,
    exchange: r.exchange as Instrument["exchange"],
    isin: r.isin as string | null,
    kind: r.kind as Instrument["kind"],
    classification: r.classification as string,
    lotSize: Number(r.lot_size),
    status: r.status as Instrument["status"],
    importedAt: r.imported_at as string,
    sector: null,
  }
}
export async function resolveInstrument(
  value: string
): Promise<Instrument | null> {
  const db = database()
  if (value.includes("|")) {
    const { data, error } = await db
      .from("market_instruments")
      .select("*")
      .eq("instrument_key", value)
      .maybeSingle()
    if (error)
      throw new AppError(
        "CATALOGUE_ERROR",
        "Instrument lookup is temporarily unavailable.",
        503
      )
    return data ? instrumentFromRow(data) : null
  }
  const { data, error } = await db
    .from("market_instruments")
    .select("*")
    .ilike("symbol", value.replace(/[%_]/g, "\\$&"))
    .eq("status", "active")
    .order("exchange", { ascending: false })
    .limit(1)
  if (error)
    throw new AppError(
      "CATALOGUE_ERROR",
      "Instrument lookup is temporarily unavailable.",
      503
    )
  return data?.[0] ? instrumentFromRow(data[0]) : null
}
export async function instrumentsByKeys(keys: string[]) {
  if (!keys.length) return []
  const db = database(),
    all: Instrument[] = []
  for (let n = 0; n < keys.length; n += 100) {
    const { data, error } = await db
      .from("market_instruments")
      .select("*")
      .in("instrument_key", keys.slice(n, n + 100))
    if (error)
      throw new AppError(
        "CATALOGUE_ERROR",
        "Instrument details are unavailable.",
        503
      )
    all.push(...(data ?? []).map(instrumentFromRow))
  }
  return all
}
export async function searchMarket(
  q: string,
  exchange: string,
  kind: string,
  page: number,
  size = 20
): Promise<PageResult<Instrument>> {
  const { data, error } = await database().rpc("search_market", {
    p_query: q,
    p_exchange: exchange,
    p_kind: kind,
    p_page: page,
    p_size: size,
  })
  if (error)
    throw new AppError(
      "SEARCH_ERROR",
      "Stock search is temporarily unavailable.",
      503
    )
  return data
}
export async function screenMarket(
  filters: Record<string, string | number>,
  page: number,
  size = 20
): Promise<PageResult<ScreenRow>> {
  const { data, error } = await database().rpc("screen_market", {
    p_filters: filters,
    p_page: page,
    p_size: size,
  })
  if (error)
    throw new AppError(
      "SCREENER_ERROR",
      "The screener is temporarily unavailable.",
      503
    )
  const sortFields: Record<
    string,
    "changePct" | "volume" | "price" | "pe" | "roe"
  > = {
    gainers: "changePct",
    losers: "changePct",
    volume: "volume",
    price: "price",
    pe: "pe",
    roe: "roe",
  }
  const field = sortFields[String(filters.sort)]
  const descending = ["gainers", "volume", "roe"].includes(String(filters.sort))
  data.data.sort((a: ScreenRow, b: ScreenRow) => {
    if (field) {
      const x = a[field],
        y = b[field]
      if (x == null && y != null) return 1
      if (x != null && y == null) return -1
      if (x != null && y != null && x !== y)
        return (x - y) * (descending ? -1 : 1)
    }
    return (
      a.symbol.toLowerCase().localeCompare(b.symbol.toLowerCase()) ||
      a.exchange.localeCompare(b.exchange) ||
      a.key.localeCompare(b.key)
    )
  })
  let membershipAt: string | null = null,
    source: string | null = null
  if (filters.universe && filters.universe !== "all") {
    const membership = await database()
      .from("market_universe_sources")
      .select("effective_date,source_url")
      .eq("universe", filters.universe)
      .maybeSingle()
    if (membership.error)
      throw new AppError(
        "MEMBERSHIP_ERROR",
        "Stock-group membership is temporarily unavailable.",
        503
      )
    membershipAt = membership.data?.effective_date ?? null
    source = membership.data?.source_url ?? null
  }
  return {
    ...data,
    ranking: {
      mode: "snapshot",
      asOf: data.coverage.snapshotAt,
      universe: String(filters.universe ?? "all"),
      membershipAt,
      source,
    },
  }
}
export async function coverage(): Promise<Coverage> {
  const { data, error } = await database().rpc("market_coverage")
  if (error)
    throw new AppError(
      "CATALOGUE_ERROR",
      "Market coverage is unavailable.",
      503
    )
  return data
}
export async function fundamentals(isin: string): Promise<Fundamentals | null> {
  const { data, error } = await database()
    .from("company_fundamentals")
    .select("*")
    .eq("isin", isin)
    .maybeSingle()
  if (error)
    throw new AppError(
      "FUNDAMENTALS_ERROR",
      "Company research is temporarily unavailable.",
      503
    )
  return data
    ? {
        isin,
        description: data.description,
        sector: data.sector,
        pe: data.pe,
        pb: data.pb,
        roe: data.roe,
        roce: data.roce,
        ratiosAt: data.ratios_at,
        profileAt: data.profile_at,
        ratiosStatus: data.ratios_status,
        profileStatus: data.profile_status,
      }
    : null
}
export async function marketSession(exchange: "NSE" | "BSE" = "NSE") {
  const db = database(),
    cacheKey = `session:v2:${exchange}`,
    owner = randomUUID()
  const { data, error } = await db.rpc("claim_market_cache_owned", {
    p_owner: owner,
    p_key: cacheKey,
    p_ttl_seconds: 15,
  })
  if (error) return null
  if (!data.claimed)
    return data.payload && Date.now() - Date.parse(data.payload.asOf) < 30000
      ? (data.payload as { status: string; asOf: string })
      : null
  try {
    const raw = await provider(`/v2/market/status/${exchange}`)
    const result = {
      status: String(raw.data?.status ?? "UNKNOWN"),
      asOf: new Date().toISOString(),
    }
    await db.rpc("finish_market_cache_owned", {
      p_owner: owner,
      p_key: cacheKey,
      p_payload: result,
    })
    return result
  } catch {
    await db.rpc("release_market_cache_owned", {
      p_key: cacheKey,
      p_owner: owner,
    })
    return null
  }
}
export async function quotes(keys: string[]): Promise<Record<string, Quote>> {
  if (!keys.length) return {}
  const db = database(),
    result: Record<string, Quote> = {}
  for (let n = 0; n < keys.length; n += 100) {
    const batch = [...new Set(keys.slice(n, n + 100))],
      owner = randomUUID()
    const { data: claimed, error } = await db.rpc("claim_quotes", {
      p_keys: batch,
      p_owner: owner,
    })
    if (error)
      throw new AppError(
        "CACHE_ERROR",
        "The quote cache is temporarily unavailable.",
        503
      )
    if (claimed?.length) {
      try {
        const raw = await provider(
          `/v2/market-quote/quotes?instrument_key=${encodeURIComponent(claimed.join(","))}`
        )
        const normalized = normalizeQuotes(raw.data ?? {})
        const { error: saved } = await db.rpc("finish_quotes", {
          p_owner: owner,
          p_quotes: normalized,
        })
        if (saved)
          throw new AppError(
            "CACHE_ERROR",
            "Could not save current quotes.",
            503
          )
      } catch (e) {
        const { data: previous } = await db
          .from("market_quotes")
          .select("payload")
          .in("instrument_key", batch)
        if (!previous?.some((r) => r.payload?.key)) throw e
      } finally {
        await db
          .from("market_quotes")
          .update({ lease_owner: null, lease_until: null })
          .eq("lease_owner", owner)
      }
    }
    const { data, error: readError } = await db
      .from("market_quotes")
      .select("payload")
      .in("instrument_key", batch)
    if (readError)
      throw new AppError("CACHE_ERROR", "Current prices are unavailable.", 503)
    for (const r of data ?? [])
      if (r.payload?.key) result[r.payload.key] = r.payload as Quote
  }
  return result
}
export async function history(
  key: string,
  range: string,
  format = "line",
  interval = "5"
) {
  const end = new Date(),
    date = (d: Date) =>
      d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
  const encoded = encodeURIComponent(key)
  const path =
    range === "1D"
      ? `/v3/historical-candle/intraday/${encoded}/minutes/${interval}`
      : `/v3/historical-candle/${encoded}/days/1/${date(end)}/${date(new Date(end.getTime() - (MARKET.ranges[range as keyof typeof MARKET.ranges] ?? 31) * 86400000))}`
  const db = database(),
    cacheKey = `history:v3:${key}:${range}:${format}:${interval}`,
    owner = randomUUID()
  const { data, error } = await db.rpc("claim_market_cache_owned", {
    p_owner: owner,
    p_key: cacheKey,
    p_ttl_seconds:
      range === "1D" ? MARKET.candlePollMs / 1000 : MARKET.historyTtlSeconds,
  })
  if (error)
    throw new AppError("CACHE_ERROR", "Chart cache is unavailable.", 503)
  if (!data.claimed) {
    if (data.payload) return data.payload
    throw new AppError("RATE_LIMIT", "Chart is updating. Please retry.", 429)
  }
  try {
    const rows = (await provider(path)).data?.candles ?? []
    const points =
      format === "candles"
        ? normalizeCandles(rows).map((c) => ({
            ...c,
            observedAt: new Date().toISOString(),
          }))
        : normalizeHistory(rows)
    const { error, data: saved } = await db.rpc("finish_market_cache_owned", {
      p_owner: owner,
      p_key: cacheKey,
      p_payload: points,
    })
    if (error || !saved)
      throw new AppError("CACHE_ERROR", "Chart cache is unavailable.", 503)
    return points
  } finally {
    await db.rpc("release_market_cache_owned", {
      p_key: cacheKey,
      p_owner: owner,
    })
  }
}
const timingCache = new Map<
  string,
  { at: number; sessions: TradingSession[] }
>()
export async function tradingSessions(
  exchange: "NSE" | "BSE",
  date = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
): Promise<TradingSession[]> {
  const key = `${exchange}:${date}`,
    cached = timingCache.get(key)
  if (cached && Date.now() - cached.at < MARKET.membershipTtlMs)
    return cached.sessions
  try {
    const raw = await provider(`/v2/market/timings/${date}`)
    if (!Array.isArray(raw.data)) return []
    const sessions = raw.data
      .filter(
        (r: { exchange: string; start_time: number; end_time: number }) =>
          r.exchange === exchange &&
          Number.isFinite(r.start_time) &&
          Number.isFinite(r.end_time) &&
          r.end_time > r.start_time
      )
      .map((r: { start_time: number; end_time: number }) => ({
        start: new Date(r.start_time).toISOString(),
        end: new Date(r.end_time).toISOString(),
      }))
    if (timingCache.size > 10) timingCache.clear()
    timingCache.set(key, { at: Date.now(), sessions })
    return sessions
  } catch {
    return []
  }
}
