import { timingSafeEqual } from "node:crypto"
import { database } from "@/lib/stox/server"
import { coverage } from "@/lib/stox/market-server"
import { rankingStatus } from "@/lib/stox/ranking-server"

export async function GET(request: Request) {
  const secret = process.env.HEALTH_CHECK_SECRET
  const supplied =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ?? ""
  if (
    !secret ||
    Buffer.byteLength(supplied) !== Buffer.byteLength(secret) ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(secret))
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  let databaseHealthy = false
  try {
    const { error } = await database()
      .from("market_cache")
      .select("cache_key")
      .limit(1)
    databaseHealthy = !error
  } catch {
    /* Return configuration health without credential values. */
  }
  const expiresAt = process.env.UPSTOX_TOKEN_EXPIRY
  const tokenExpiry =
    expiresAt && Number.isFinite(Date.parse(expiresAt)) ? expiresAt : null
  const tokenConfigured = !!process.env.UPSTOX_ACCESS_TOKEN
  const tokenExpired = tokenExpiry
    ? Date.parse(tokenExpiry) <= Date.now()
    : false
  const baseHealthy = databaseHealthy && tokenConfigured && !tokenExpired
  let rankings = null
  let market = null
  let recentJobs = null
  try {
    rankings = await rankingStatus()
    market = await coverage()
    const { data } = await database()
      .from("ingestion_runs")
      .select("job,status,started_at,completed_at,processed,error_code")
      .order("started_at", { ascending: false })
      .limit(6)
    recentJobs = data
  } catch {
    /* Report unavailable ingestion state without exposing errors. */
  }
  return Response.json(
    {
      healthy:
        baseHealthy &&
        !(rankings?.enabled && rankings.session === "open" && rankings.delayed),
      rankings,
      rankingQuotaEstimates: rankings
        ? {
            edgeInvocationsPer30DayMonth: 86400,
            quoteRequestsPerMinute: Math.ceil(rankings.expected / 500) * 2,
            manifestEgressPer22SessionMonthBytes:
              (rankings.manifestBytes ?? 0) * 375 * 2 * 22,
            databaseSoftLimitBytes: 400 * 1024 * 1024,
            note: "Estimates exclude existing account usage and browser/API traffic; provider response bytes are incoming data.",
          }
        : null,
      databaseHealthy,
      tokenConfigured,
      tokenExpiry,
      tokenExpired,
      market,
      catalogueAgeSeconds: market?.catalogueAt
        ? Math.max(
            0,
            Math.floor((Date.now() - Date.parse(market.catalogueAt)) / 1000)
          )
        : null,
      snapshotAgeSeconds: market?.snapshotAt
        ? Math.max(
            0,
            Math.floor((Date.now() - Date.parse(market.snapshotAt)) / 1000)
          )
        : null,
      recentJobs,
      checkedAt: new Date().toISOString(),
    },
    {
      status:
        baseHealthy &&
        !(rankings?.enabled && rankings.session === "open" && rankings.delayed)
          ? 200
          : 503,
      headers: { "Cache-Control": "no-store" },
    }
  )
}
