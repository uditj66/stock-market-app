// Imported only by server-only entry points and the trusted ingestion runner.
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
let cachedDatabase: SupabaseClient | undefined
let databaseConfiguration = ""
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public rateLimit?: {
      source: "budget" | "upstream" | "deadline"
      retryAfterMs?: number
    }
  ) {
    super(message)
  }
}
export function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key)
    throw new AppError(
      "NOT_CONFIGURED",
      "The market database is not configured.",
      503
    )
  const configuration = `${url}:${key}`
  if (cachedDatabase && databaseConfiguration === configuration)
    return cachedDatabase
  databaseConfiguration = configuration
  return (cachedDatabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }))
}
export const pause = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms))
function endpoint(path: string) {
  if (path.includes("/fundamentals/"))
    return path.split("?")[0].split("/").at(-1)!
  if (path.includes("/historical-candle/")) return "historical"
  if (path.includes("/market-quote/")) return "quotes"
  if (path.includes("/market/status/")) return "session"
  return path.split("?")[0]
}
export async function provider(
  path: string,
  options: { background?: boolean; wait?: boolean; deadline?: number } = {}
) {
  const token = process.env.UPSTOX_ACCESS_TOKEN
  if (!token)
    throw new AppError(
      "TOKEN_MISSING",
      "Market-data access is not configured.",
      503
    )
  const expiry = process.env.UPSTOX_TOKEN_EXPIRY
  if (expiry && Date.parse(expiry) <= Date.now())
    throw new AppError(
      "TOKEN_EXPIRED",
      "The market-data token has expired.",
      503
    )
  const db = database(),
    until = Math.min(options.deadline ?? Infinity, Date.now() + 65000)
  const limited = (
    source: "budget" | "upstream" | "deadline",
    retryAfterMs?: number
  ) =>
    new AppError(
      "RATE_LIMIT",
      "Market data is busy. Please retry shortly.",
      429,
      {
        source,
        ...(retryAfterMs == null ? {} : { retryAfterMs }),
      }
    )
  const remaining = () => {
    const ms = until - Date.now()
    if (ms <= 0) throw limited("deadline")
    return Math.max(1, Math.min(10000, Math.floor(ms)))
  }
  async function reserve() {
    for (;;) {
      const { data, error } = await db
        .rpc("acquire_provider_budget", {
          p_endpoint: endpoint(path),
          p_background: options.background ?? false,
        })
        .abortSignal(AbortSignal.timeout(remaining()))
      if (error) {
        if (Date.now() >= until) throw limited("deadline")
        throw new AppError(
          "BUDGET_ERROR",
          "The shared provider budget is unavailable.",
          503
        )
      }
      remaining()
      if (data) return
      if (!options.wait || Date.now() + 2000 >= until) throw limited("budget")
      await pause(2000)
    }
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    await reserve()
    let response: Response
    const timeout = remaining()
    try {
      response = await fetch(`https://api.upstox.com${path}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(timeout),
      })
      if (response.ok) return await response.json()
    } catch {
      if (Date.now() >= until) throw limited("deadline")
      throw new AppError(
        "PROVIDER_UNAVAILABLE",
        "Market data is temporarily unavailable.",
        502
      )
    }
    if (response.status === 429) {
      const header = response.headers.get("retry-after")
      const seconds = header == null || !header.trim() ? NaN : Number(header)
      const date = header ? Date.parse(header) : NaN
      const backoff = Number.isFinite(seconds)
        ? seconds >= 0
          ? seconds * 1000
          : 5000
        : Number.isFinite(date)
          ? Math.max(0, date - Date.now())
          : 5000
      // Never shorten the provider's cooldown to fit our own deadline.
      if (!options.wait || attempt > 0 || Date.now() + backoff >= until)
        throw limited("upstream", backoff)
      await pause(backoff)
      continue
    }
    throw new AppError(
      response.status === 401 || response.status === 403
        ? "PROVIDER_AUTH"
        : response.status === 404 || response.status === 400
          ? "NOT_AVAILABLE"
          : "PROVIDER_ERROR",
      response.status === 401
        ? "The market-data token is invalid or expired."
        : "This provider data is currently unavailable.",
      response.status === 404 || response.status === 400 ? 404 : 502
    )
  }
  throw new AppError("PROVIDER_ERROR", "Market data is unavailable.", 502)
}
