// Trusted local administration. Credentials are read from .env.local and never logged.
import { database, provider } from "../lib/stox/data-provider"
const db = database()
const checked = <T>(result: { data: T; error: unknown }): NonNullable<T> => {
  if (result.error) throw new Error("RANKING_ADMIN_DATABASE_ERROR")
  return result.data as NonNullable<T>
}
if (process.argv.includes("--sessions")) {
  const date = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  })
  const response = await provider(`/v2/market/timings/${date}`)
  const windows = response.data
    .filter((w: { exchange: string; start_time: number; end_time: number }) =>
      ["NSE", "BSE"].includes(w.exchange)
    )
    .map((w: { start_time: number; end_time: number }) => ({
      start: new Date(w.start_time).toISOString(),
      end: new Date(w.end_time).toISOString(),
    }))
  const saved = await db.rpc("ranking_session", { p_windows: windows })
  console.log(
    JSON.stringify({
      sessions: windows,
      error: saved.error
        ? { code: saved.error.code, message: saved.error.message }
        : null,
    })
  )
}
if (process.argv.includes("--probe")) {
  const rows = checked(
    await db
      .from("market_instruments")
      .select("instrument_key")
      .eq("status", "active")
      .order("instrument_key")
      .limit(500)
  )
  const keys = rows.map((r) => r.instrument_key)
  for (const version of ["v2", "v3"]) {
    checked(
      await db.rpc("acquire_provider_budget", {
        p_endpoint: "quotes",
        p_background: true,
      })
    )
    const url = `https://api.upstox.com/${version}/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(","))}`
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${process.env.UPSTOX_ACCESS_TOKEN}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10000),
    })
    const text = await response.text()
    let codes: string[] = []
    try {
      codes =
        JSON.parse(text).errors?.map(
          (e: { errorCode: string }) => e.errorCode
        ) ?? []
    } catch {
      /* Non-JSON provider error. */
    }
    console.log(
      JSON.stringify({
        version,
        keys: keys.length,
        urlBytes: url.length,
        httpStatus: response.status,
        responseBytes: text.length,
        codes,
      })
    )
  }
}
if (process.argv.includes("--probe-all")) {
  const rows: { instrument_key: string }[] = []
  for (let offset = 0; ; offset += 1000) {
    const batch = checked(
      await db
        .from("market_instruments")
        .select("instrument_key")
        .eq("status", "active")
        .order("instrument_key")
        .range(offset, offset + 999)
    )
    rows.push(...batch)
    if (batch.length < 1000) break
  }
  for (let offset = 0; offset < rows.length; offset += 500) {
    const keys = rows.slice(offset, offset + 500).map((r) => r.instrument_key)
    try {
      await provider(
        `/v3/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(","))}`,
        { background: true, wait: true }
      )
      console.log(JSON.stringify({ batch: offset / 500, status: "ok" }))
    } catch {
      console.log(
        JSON.stringify({
          batch: offset / 500,
          status: "failed",
          first: keys[0],
          last: keys.at(-1),
        })
      )
    }
  }
}
if (process.argv.includes("--probe-tail")) {
  const rows = checked(
    await db
      .from("market_instruments")
      .select("instrument_key,kind")
      .eq("status", "active")
      .order("instrument_key")
      .range(8500, 8999)
  )
  for (const indices of [false, true]) {
    const keys = rows
      .filter((r) => (r.kind === "index") === indices)
      .map((r) => r.instrument_key)
    try {
      await provider(
        `/v3/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(","))}`,
        { background: true, wait: true }
      )
      console.log(JSON.stringify({ indices, keys: keys.length, status: "ok" }))
    } catch {
      console.log(
        JSON.stringify({ indices, keys: keys.length, status: "failed" })
      )
    }
  }
}
if (process.argv.includes("--configure")) {
  checked(
    await db.rpc("configure_ranking_collector", {
      p_url: process.env.NEXT_PUBLIC_SUPABASE_URL,
      p_token: process.env.UPSTOX_ACCESS_TOKEN,
      p_expiry: process.env.UPSTOX_TOKEN_EXPIRY ?? "",
    })
  )
  console.log(JSON.stringify({ configured: true, scheduleChanged: false }))
}
if (process.argv.includes("--validate")) {
  const config = checked(await db.rpc("ranking_worker_config"))
  if (!config?.secret) throw new Error("RANKING_SECRET_NOT_CONFIGURED")
  const count = Number(process.env.RANKING_VALIDATION_CYCLES ?? "3")
  for (let cycle = 0; cycle < count; cycle++) {
    const started = Date.now()
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/market-rankings`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ranking-secret": config.secret,
        },
        body: JSON.stringify({ validate: true }),
        signal: AbortSignal.timeout(40000),
      }
    )
    const result = await response.json()
    console.log(
      JSON.stringify({
        cycle: cycle + 1,
        httpStatus: response.status,
        ...result,
      })
    )
    if (!response.ok || result.status !== "published") {
      process.exitCode = 1
      break
    }
    if (cycle + 1 < count)
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, 30000 - (Date.now() - started)))
      )
  }
}
if (
  !process.argv.some((value) => ["--configure", "--validate"].includes(value))
) {
  console.log(JSON.stringify(checked(await db.rpc("ranking_status"))))
}
