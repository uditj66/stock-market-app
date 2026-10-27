type Window = { start: string; end: string }
type Config = {
  token: string | null
  expiry?: string | null
  sessions?: Window[] | null
  session_checked_at?: string | null
  final_for?: string | null
}
export type CollectorDependencies = {
  // RPC responses have different validated shapes at each database boundary.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc: (name: string, args?: Record<string, unknown>) => Promise<any>
  fetch: typeof fetch
  now: () => number
  uuid: () => string
}
class CollectorError extends Error {
  constructor(
    public code: string,
    public retryAfter?: string
  ) {
    super(code)
  }
}
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null
export function compactQuotes(
  keys: string[],
  data: Record<string, Record<string, unknown>>
) {
  const byKey = new Map(
    Object.values(data).map((row) => [row.instrument_token, row])
  )
  return keys.map((key) => {
    const q = byKey.get(key)
    const price = number(q?.last_price),
      change = number(q?.net_change)
    const ohlc = q?.ohlc as Record<string, unknown> | undefined
    const close =
      number(q?.prev_close_price) ??
      (price != null && change != null ? price - change : number(ohlc?.close))
    const time = q?.timestamp
    const timestamp =
      typeof time === "number"
        ? time
        : typeof time === "string"
          ? Date.parse(time)
          : NaN
    return {
      key,
      price,
      change: change ?? (price != null && close != null ? price - close : null),
      changePct:
        price != null && close != null && close > 0
          ? ((price - close) / close) * 100
          : null,
      volume: number(q?.volume),
      asOf: Number.isFinite(timestamp)
        ? new Date(timestamp).toISOString()
        : null,
    }
  })
}
export async function collectRankings(
  d: CollectorDependencies,
  config: Config
) {
  const start = d.now(),
    deadline = start + 25000
  let id: string | undefined,
    owner: string | undefined,
    providerBytes = 0,
    failedBatches = 0
  let phase = "session_refresh"
  async function provider(path: string) {
    if (!config.token) throw new CollectorError("TOKEN_MISSING")
    if (config.expiry && Date.parse(config.expiry) <= d.now())
      throw new CollectorError("TOKEN_EXPIRED")
    if (d.now() >= deadline) throw new CollectorError("DEADLINE")
    const reserved = await d.rpc("acquire_provider_budget", {
      p_endpoint: "quotes",
      p_background: true,
    })
    if (!reserved) throw new CollectorError("RATE_LIMIT_BUDGET")
    let response: Response
    try {
      response = await d.fetch(`https://api.upstox.com${path}`, {
        headers: {
          Authorization: `Bearer ${config.token}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(
          Math.max(1, Math.min(6000, deadline - d.now()))
        ),
      })
    } catch {
      throw new CollectorError("PROVIDER_UNAVAILABLE")
    }
    if (response.status === 429) {
      const retry = response.headers.get("retry-after")
      const seconds = retry?.trim() ? Number(retry) : NaN
      const at = Number.isFinite(seconds)
        ? d.now() + Math.max(0, seconds) * 1000
        : Date.parse(retry ?? "")
      throw new CollectorError(
        "RATE_LIMIT_UPSTREAM",
        new Date(
          Number.isFinite(at) ? Math.max(at, d.now() + 1000) : d.now() + 60000
        ).toISOString()
      )
    }
    if (response.status === 401 || response.status === 403)
      throw new CollectorError("PROVIDER_AUTH")
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      const upstreamCode = error.errors?.[0]?.errorCode
      throw new CollectorError(
        `PROVIDER_ERROR_${response.status}${typeof upstreamCode === "string" && /^UDAPI[0-9]+$/.test(upstreamCode) ? `_${upstreamCode}` : ""}`
      )
    }
    const text = await response.text()
    providerBytes += new TextEncoder().encode(text).length
    const result = JSON.parse(text)
    if (
      result.status !== "success" ||
      !result.data ||
      typeof result.data !== "object"
    )
      throw new CollectorError("INVALID_PROVIDER_DATA")
    return result.data
  }
  try {
    let windows = config.sessions
    if (
      !windows ||
      !config.session_checked_at ||
      new Date(config.session_checked_at).toLocaleDateString("en-CA", {
        timeZone: "Asia/Kolkata",
      }) !==
        new Date(start).toLocaleDateString("en-CA", {
          timeZone: "Asia/Kolkata",
        }) ||
      start - Date.parse(config.session_checked_at) > 300000
    ) {
      const date = new Date(start).toLocaleDateString("en-CA", {
        timeZone: "Asia/Kolkata",
      })
      const timings = await provider(`/v2/market/timings/${date}`)
      if (!Array.isArray(timings))
        throw new CollectorError("SESSION_UNAVAILABLE")
      windows = timings
        .filter(
          (w) =>
            ["NSE", "BSE"].includes(w.exchange) &&
            Number.isFinite(w.start_time) &&
            Number.isFinite(w.end_time) &&
            w.end_time > w.start_time
        )
        .map((w) => ({
          start: new Date(w.start_time).toISOString(),
          end: new Date(w.end_time).toISOString(),
        }))
      await d.rpc("ranking_session", { p_windows: windows })
    }
    phase = "session_gate"
    const open = windows.some(
      (w) => start >= Date.parse(w.start) && start <= Date.parse(w.end)
    )
    const end = Math.max(...windows.map((w) => Date.parse(w.end)))
    const final =
      !open &&
      Number.isFinite(end) &&
      start > end &&
      Date.parse(config.final_for ?? "") !== end
    if (!open && !final) return { status: "market_closed" }
    phase = "manifest"
    id = d.uuid()
    owner = d.uuid()
    const manifest = await d.rpc("ranking_begin", { p_id: id, p_owner: owner })
    if (!manifest) return { status: "leased_or_cooling_down" }
    const keys = Object.entries(
      manifest.keys as Record<string, string>
    ).flatMap(([prefix, ids]) =>
      ids.split("\n").map((suffix) => `${prefix}|${suffix}`)
    )
    phase = "quote_batches"
    const batches: string[][] = []
    for (let i = 0; i < keys.length; i += 500)
      batches.push(keys.slice(i, i + 500))
    let next = 0,
      failure: unknown
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (!failure && next < batches.length) {
          const batch = batches[next++]
          try {
            const data = await provider(
              `/v3/market-quote/quotes?instrument_key=${encodeURIComponent(batch.join(","))}`
            )
            await d.rpc("ranking_stage", {
              p_id: id,
              p_owner: owner,
              p_quotes: compactQuotes(batch, data),
            })
          } catch (error) {
            failedBatches++
            failure = error
          }
        }
      })
    )
    if (failure) throw failure
    if (d.now() >= deadline) throw new CollectorError("DEADLINE")
    phase = "publish"
    const collectedAt = new Date(d.now()).toISOString()
    const publication = await d.rpc("ranking_publish", {
      p_id: id,
      p_owner: owner,
      p_collected_at: collectedAt,
      p_bytes: providerBytes,
      p_final_for: final ? new Date(end).toISOString() : null,
    })
    return {
      status: "published",
      generationId: id,
      expected: manifest.expected,
      priced: publication.priced,
      durationMs: d.now() - start,
      providerBytes,
      failedBatches,
    }
  } catch (error) {
    const code =
      error instanceof CollectorError
        ? error.code
        : error instanceof Error &&
            /^DATABASE_[0-9]{3}_[A-Z0-9_]+$/.test(error.message)
          ? error.message
          : "COLLECTOR_FAILED"
    const retry = error instanceof CollectorError ? error.retryAfter : undefined
    if (id && owner)
      await d
        .rpc("ranking_fail", {
          p_id: id,
          p_owner: owner,
          p_code: code,
          p_retry_after: retry ?? null,
        })
        .catch(() => {})
    else
      await d
        .rpc("ranking_report_failure", {
          p_code: code,
          p_retry_after: retry ?? null,
          p_at: new Date(start).toISOString(),
        })
        .catch(() => {})
    return {
      status: "failed",
      phase,
      errorType: error instanceof Error ? error.name : "Unknown",
      code,
      failedBatches,
      durationMs: d.now() - start,
    }
  }
}
