import { randomUUID } from "node:crypto"
import { AppError, database, provider } from "./data-provider"
import { fetchChartHistory, marketDate, type ChartRange } from "./chart-history"
import type { Candle, TradingSession } from "./candles"
import type { Point } from "./domain"

export type HistoryResult = {
  data: (Candle | Point)[]
  sessions?: TradingSession[]
  sessionDate: string | null
  cacheUpdatedAt: string
  lastCandleAt: string | null
  cacheState: "fresh" | "stale"
  retryAfterMs?: number
}
export async function cachedHistory(
  key: string,
  range: ChartRange,
  format: string,
  interval: string,
  timings: (
    exchange: "NSE" | "BSE",
    date: string,
    options?: { deadline?: number; background?: boolean }
  ) => Promise<TradingSession[]>,
  defer?: (task: () => Promise<void>) => void,
  background = false
): Promise<HistoryResult> {
  const start = performance.now(),
    db = database(),
    owner = randomUUID()
  const cacheKey = `history:v6:${key}:${range}:${format}:${interval}`
  const { data: claim, error } = await db.rpc("claim_chart_history", {
    p_key: cacheKey,
    p_owner: owner,
    p_ttl_seconds: ["1D", "1W", "1M"].includes(range) ? 60 : 3600,
  })
  if (error)
    throw new AppError("CACHE_ERROR", "Chart cache is unavailable.", 503)
  const cached = claim.payload as HistoryResult | null
  const usable =
    cached &&
    Array.isArray(cached.data) &&
    Number.isFinite(Date.parse(claim.updated_at)) &&
    Date.now() - Date.parse(claim.updated_at) <= 7 * 86400000
  const refresh = async (isBackground = background): Promise<HistoryResult> => {
    const now = new Date(),
      deadline = Date.now() + 30000
    try {
      const exchange = key.startsWith("BSE") ? "BSE" : "NSE"
      const sessionsTask = ["1D", "1W", "1M"].includes(range)
        ? timings(exchange, marketDate(now), {
            deadline,
            background: isBackground,
          })
        : Promise.resolve([])
      const [bars, currentSessions] = await Promise.all([
        fetchChartHistory(
          (path) => provider(path, { deadline, background: isBackground }),
          key,
          range,
          interval,
          now
        ),
        sessionsTask,
      ])
      const sessionDate =
        range === "1D" && bars.length ? marketDate(bars.at(-1)!.time) : null
      const sessions =
        sessionDate && sessionDate !== marketDate(now)
          ? await timings(exchange, sessionDate, {
              deadline,
              background: isBackground,
            })
          : currentSessions
      const observedAt = new Date().toISOString()
      const rows = bars.map((c) => ({
        ...c,
        observedAt,
        ...(["1W", "1M"].includes(range)
          ? {
              inProgress:
                Date.parse(c.time) <= now.getTime() &&
                Date.parse(c.time) + (range === "1W" ? 300000 : 3600000) >
                  now.getTime() &&
                sessions.some(
                  (s) =>
                    now.getTime() >= Date.parse(s.start) &&
                    now.getTime() < Date.parse(s.end)
                ),
            }
          : {}),
      }))
      const result: HistoryResult = {
        data:
          format === "candles"
            ? rows
            : rows.map((c) => ({ time: c.time, value: c.close })),
        sessionDate,
        ...(format === "candles" && range === "1D" ? { sessions } : {}),
        cacheUpdatedAt: observedAt,
        lastCandleAt: bars.at(-1)?.time ?? null,
        cacheState: "fresh",
      }
      const { error: saveError, data: saved } = await db.rpc(
        "finish_market_cache_owned",
        { p_key: cacheKey, p_owner: owner, p_payload: result }
      )
      if (saveError || !saved)
        throw new AppError(
          "CACHE_ERROR",
          "Chart cache could not be updated.",
          503
        )
      return result
    } finally {
      await db.rpc("release_market_cache_owned", {
        p_key: cacheKey,
        p_owner: owner,
      })
    }
  }
  if (usable) {
    if (claim.claimed) {
      if (defer)
        defer(async () => {
          try {
            await refresh(true)
          } catch (e) {
            console.error(
              JSON.stringify({
                event: "chart_refresh_failed",
                code: e instanceof AppError ? e.code : "INTERNAL",
              })
            )
          }
        })
      else return refresh()
    }
    return {
      ...cached,
      cacheUpdatedAt: claim.updated_at,
      cacheState: claim.fresh ? "fresh" : "stale",
      ...(!claim.fresh ? { retryAfterMs: 1000 } : {}),
    }
  }
  if (!claim.claimed)
    throw new AppError("RATE_LIMIT", "Chart is updating. Please retry.", 429, {
      source: "budget",
      retryAfterMs: 1000,
    })
  const result = await refresh()
  console.info(
    JSON.stringify({
      event: "chart_history",
      cacheState: "miss",
      milliseconds: Math.round(performance.now() - start),
    })
  )
  return result
}
