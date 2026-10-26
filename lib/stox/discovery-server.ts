import { randomUUID } from "node:crypto"
import { database, provider, AppError } from "./data-provider"
import { screenMarket, instrumentsByKeys } from "./market-data"
import {
  normalizeNews,
  normalizeMtf,
  record,
  type DiscoveryResult,
  type SectorTrend,
} from "./discovery"

export async function cachedDiscovery<T>(
  key: string,
  ttl: number,
  load: () => Promise<{ data: T[]; asOf: string | null }>
): Promise<DiscoveryResult<T>> {
  const db = database(),
    owner = randomUUID()
  const { data: claim, error } = await db.rpc("claim_market_cache_owned", {
    p_key: key,
    p_owner: owner,
    p_ttl_seconds: ttl,
  })
  if (error || !claim)
    throw new AppError(
      "CACHE_ERROR",
      "Discovery data is temporarily unavailable.",
      503
    )
  const cached = claim.payload as DiscoveryResult<T> | null
  const age = Date.now() - Date.parse(cached?.fetchedAt ?? "")
  const usable =
    cached && Array.isArray(cached.data) && age >= 0 && age <= 86400000
  if (!claim.claimed) {
    if (usable) return { ...cached, stale: age > ttl * 1000 }
    throw new AppError(
      "DISCOVERY_BUSY",
      "This section is refreshing. Try again shortly.",
      503
    )
  }
  try {
    const result = {
      ...(await load()),
      fetchedAt: new Date().toISOString(),
      stale: false,
    }
    const saved = await db.rpc("finish_market_cache_owned", {
      p_key: key,
      p_owner: owner,
      p_payload: result,
    })
    if (saved.error || !saved.data)
      throw new AppError(
        "CACHE_ERROR",
        "This section could not be refreshed.",
        503
      )
    return result
  } catch (error) {
    if (usable) return { ...cached, stale: true }
    throw error
  } finally {
    await db.rpc("release_market_cache_owned", { p_key: key, p_owner: owner })
  }
}
export function discoveryNews() {
  return cachedDiscovery("discovery:news:v1", 300, async () => {
    const active = await screenMarket(
      { companies: "true", universe: "all", sort: "volume", volumeMin: 0 },
      1,
      50
    )
    const keys = active.data.slice(0, 30).map((i) => i.key)
    if (!keys.length) return { data: [], asOf: active.coverage.snapshotAt }
    const payload = await provider(
      `/v2/news?category=instrument_keys&instrument_keys=${encodeURIComponent(keys.join(","))}&page_number=1&page_size=100`,
      { deadline: Date.now() + 15000 }
    )
    return {
      data: normalizeNews(payload, keys).map((article) => ({
        ...article,
        companies: active.data
          .filter((i) => article.instruments.includes(i.key))
          .map(({ key, name, symbol }) => ({ key, name, symbol })),
      })),
      asOf: new Date().toISOString(),
    }
  })
}
export function discoveryMtf() {
  return cachedDiscovery("discovery:mtf:v1", 60, async () => {
    const payload = await provider(
      "/v2/market/smartlist/mtf?page_number=1&page_size=20",
      { deadline: Date.now() + 15000 }
    )
    const source = record(payload).data,
      data = record(source)
    if (!Array.isArray(data.smartlist))
      throw new AppError(
        "PROVIDER_ERROR",
        "MTF data is temporarily unavailable.",
        502
      )
    const keys = [
      ...new Set(
        data.smartlist
          .map((item) => String(record(item).instrument_key))
          .filter((key) => /^(NSE|BSE)_EQ\|/.test(key))
      ),
    ]
    const instruments = await instrumentsByKeys(keys)
    const time =
      typeof data.time_stamp === "number" && Number.isFinite(data.time_stamp)
        ? new Date(data.time_stamp).toISOString()
        : null
    return { data: normalizeMtf(payload, instruments), asOf: time }
  })
}
export async function discoverySectors(): Promise<
  DiscoveryResult<SectorTrend>
> {
  const { data, error } = await database().rpc("explore_sector_trends")
  if (error)
    throw new AppError(
      "SECTOR_ERROR",
      "Sector trends are temporarily unavailable.",
      503
    )
  return {
    data: data.data,
    asOf: data.asOf,
    fetchedAt: new Date().toISOString(),
    stale: false,
  }
}
