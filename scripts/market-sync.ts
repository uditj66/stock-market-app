import { randomUUID } from "node:crypto"
import { gunzipSync } from "node:zlib"
import { database, provider, AppError } from "../lib/stox/data-provider"
import { buildCatalogue, normalizeRatios } from "../lib/stox/instrument-data"
import { normalizeQuotes } from "../lib/stox/domain"

const db = database(),
  job = process.argv[2] ?? "catalogue",
  force = process.argv.includes("--force")
const lease = randomUUID()
const checked = <T>(result: {
  data: T
  error: { code?: string } | null
}): NonNullable<T> => {
  if (result.error) throw new Error(`DATABASE_${result.error.code ?? "ERROR"}`)
  return result.data as NonNullable<T>
}
async function file(name: string) {
  const response = await fetch(
    `https://assets.upstox.com/market-quote/instruments/exchange/${name}.json.gz`,
    { signal: AbortSignal.timeout(45000) }
  )
  if (!response.ok) throw new Error("MASTER_DOWNLOAD_FAILED")
  let bytes = Buffer.from(await response.arrayBuffer())
  if (bytes[0] === 31 && bytes[1] === 139) bytes = gunzipSync(bytes)
  const data = JSON.parse(bytes.toString())
  if (!Array.isArray(data)) throw new Error("INVALID_MASTER")
  return data as Record<string, unknown>[]
}
async function createRun(kind: string) {
  const id = randomUUID()
  checked(await db.from("ingestion_runs").insert({ id, job: kind }))
  return id
}
async function catalogue() {
  const id = await createRun("catalogue")
  try {
    const [nse, bse, suspended] = await Promise.all([
      file("NSE"),
      file("BSE"),
      file("suspended-instrument"),
    ])
    const list = buildCatalogue(
      [...nse, ...bse],
      suspended,
      new Date().toISOString()
    )
    for (const exchange of ["NSE", "BSE"])
      if (
        list.filter((i) => i.exchange === exchange && i.status === "active")
          .length < 1000
      )
        throw new Error("INCOMPLETE_MASTER")
    for (let n = 0; n < list.length; n += 500)
      checked(
        await db
          .from("catalogue_staging")
          .upsert(
            list
              .slice(n, n + 500)
              .map((i) => ({ run_id: id, instrument_key: i.key, payload: i }))
          )
      )
    const count = checked(await db.rpc("publish_catalogue", { p_run: id }))
    console.log(
      JSON.stringify({
        job: "catalogue",
        published: count,
        nse: list.filter((i) => i.exchange === "NSE" && i.status === "active")
          .length,
        bse: list.filter((i) => i.exchange === "BSE" && i.status === "active")
          .length,
      })
    )
  } catch (e) {
    await db
      .from("ingestion_runs")
      .update({
        status: "failed",
        completed_at: new Date().toISOString(),
        error_code: e instanceof AppError ? e.code : "IMPORT_FAILED",
      })
      .eq("id", id)
    throw e
  }
}
async function quoteBatch(
  keys: string[],
  deadline: number
): Promise<ReturnType<typeof normalizeQuotes>> {
  try {
    return normalizeQuotes(
      (
        await provider(
          `/v2/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(","))}`,
          { background: true, wait: true, deadline }
        )
      ).data ?? {}
    )
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_AVAILABLE") {
      if (keys.length === 1) return {}
      const split = Math.ceil(keys.length / 2)
      return {
        ...(await quoteBatch(keys.slice(0, split), deadline)),
        ...(await quoteBatch(keys.slice(split), deadline)),
      }
    }
    throw e
  }
}
async function snapshot() {
  if (!force) {
    const day = new Date().toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    const time = day.match(/(\d\d):(\d\d)/),
      minutes = time ? Number(time[1]) * 60 + Number(time[2]) : 0
    if (
      /Sat|Sun/.test(day) ||
      minutes < 9 * 60 + 15 ||
      minutes > 16 * 60 + 15
    ) {
      console.log("Market snapshot skipped outside collection window.")
      return
    }
    const status = await provider("/v2/market/status/NSE", {
      background: true,
      wait: true,
    })
    if (status.data?.status !== "NORMAL_OPEN" && minutes < 15 * 60 + 30) {
      console.log("Exchange is closed; snapshot skipped.")
      return
    }
  }
  const pending = checked(
    await db
      .from("ingestion_runs")
      .select("id")
      .eq("job", "snapshot")
      .in("status", ["running", "failed"])
      .order("started_at", { ascending: false })
      .limit(1)
  )
  const id = pending?.[0]?.id ?? (await createRun("snapshot"))
  const existingSnapshot = checked(
    await db.from("market_snapshots").select("id").eq("id", id).limit(1)
  )
  if (!existingSnapshot.length)
    checked(await db.rpc("begin_snapshot", { p_id: id }))
  await db
    .from("ingestion_runs")
    .update({ status: "running", error_code: null })
    .eq("id", id)
  const deadline = Date.now() + 9 * 60 * 1000
  try {
    while (Date.now() < deadline - 15000) {
      const rows = checked(
        await db
          .from("snapshot_quotes")
          .select("instrument_key")
          .eq("snapshot_id", id)
          .eq("fetched", false)
          .order("instrument_key")
          .limit(100)
      )
      if (!rows.length) {
        checked(await db.rpc("publish_snapshot", { p_id: id }))
        console.log(JSON.stringify({ job: "snapshot", published: id }))
        return
      }
      const keys = rows.map((r) => r.instrument_key),
        values = await quoteBatch(keys, deadline)
      checked(
        await db.from("snapshot_quotes").upsert(
          keys.map((key) => ({
            snapshot_id: id,
            instrument_key: key,
            price: values[key]?.price ?? null,
            change_pct: values[key]?.changePct ?? null,
            volume: values[key]?.volume ?? null,
            observed_at: values[key]?.verifiedTime ? values[key].asOf : null,
            fetched: true,
          }))
        )
      )
      if (Object.keys(values).length)
        checked(
          await db.from("market_quotes").upsert(
            Object.values(values).map((q) => ({
              instrument_key: q.key,
              payload: q,
              received_at: q.receivedAt,
            }))
          )
        )
      checked(
        await db
          .from("ingestion_runs")
          .update({ cursor: keys.at(-1) })
          .eq("id", id)
      )
    }
    console.log(JSON.stringify({ job: "snapshot", resumable: id }))
  } catch (e) {
    await db
      .from("ingestion_runs")
      .update({
        status: "failed",
        error_code: e instanceof AppError ? e.code : "SNAPSHOT_FAILED",
      })
      .eq("id", id)
    throw e
  }
}
async function companyPart(
  isin: string,
  part: "ratios" | "profile",
  deadline: number
) {
  const at = new Date().toISOString()
  try {
    const raw = await provider(
      `/v2/fundamentals/${encodeURIComponent(isin)}/${part === "ratios" ? "key-ratios" : "profile"}`,
      { background: true, wait: true, deadline }
    )
    if (part === "ratios") {
      const values = normalizeRatios(Array.isArray(raw.data) ? raw.data : []),
        available = Object.values(values).some((v) => v != null)
      checked(
        await db
          .from("company_fundamentals")
          .update({
            ...values,
            ratios_at: at,
            ratios_status: available ? "ready" : "unavailable",
            ratios_retry_at: available
              ? null
              : new Date(Date.now() + 7 * 86400000).toISOString(),
          })
          .eq("isin", isin)
      )
    } else {
      const description =
          typeof raw.data?.company_profile === "string"
            ? raw.data.company_profile
            : null,
        sector = typeof raw.data?.sector === "string" ? raw.data.sector : null
      checked(
        await db
          .from("company_fundamentals")
          .update({
            description,
            sector,
            profile_at: at,
            profile_status: description || sector ? "ready" : "unavailable",
            profile_retry_at:
              description || sector
                ? null
                : new Date(Date.now() + 7 * 86400000).toISOString(),
          })
          .eq("isin", isin)
      )
    }
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_AVAILABLE")
      checked(
        await db
          .from("company_fundamentals")
          .update({
            [`${part}_at`]: at,
            [`${part}_status`]: "unavailable",
            [`${part}_retry_at`]: new Date(
              Date.now() + 7 * 86400000
            ).toISOString(),
          })
          .eq("isin", isin)
      )
    else throw e
  }
}
async function fundamentalsJob() {
  const id = await createRun("fundamentals"),
    deadline = Date.now() + 4 * 60 * 1000
  let processed = 0
  try {
    const now = new Date().toISOString()
    // Separate queues prevent one company's stale profile from starving ratio backfill.
    const ratios = checked(
      await db
        .from("company_fundamentals")
        .select("isin,ratios_at")
        .or(
          `ratios_at.is.null,ratios_at.lt.${new Date(Date.now() - 86400000).toISOString()}`
        )
        .or(`ratios_retry_at.is.null,ratios_retry_at.lt.${now}`)
        .order("ratios_at", { ascending: true, nullsFirst: true })
        .limit(200)
    )
    const profiles = checked(
      await db
        .from("company_fundamentals")
        .select("isin,profile_at")
        .or(
          `profile_at.is.null,profile_at.lt.${new Date(Date.now() - 7 * 86400000).toISOString()}`
        )
        .or(`profile_retry_at.is.null,profile_retry_at.lt.${now}`)
        .order("profile_at", { ascending: true, nullsFirst: true })
        .limit(200)
    )
    const work = [
      ...ratios.map((r) => ({ isin: r.isin, part: "ratios" as const })),
      ...profiles.map((r) => ({ isin: r.isin, part: "profile" as const })),
    ]
    // Interleave endpoint queues. Each endpoint reserves ten requests/minute for UI.
    for (
      let n = 0;
      n < Math.max(ratios.length, profiles.length) &&
      Date.now() < deadline - 15000;
      n++
    ) {
      const pair = [work[n], work[ratios.length + n]].filter(
        (x, index) =>
          x && (index === 0 ? n < ratios.length : n < profiles.length)
      )
      await Promise.all(
        pair.map((item) => companyPart(item.isin, item.part, deadline))
      )
      processed += pair.length
      checked(
        await db
          .from("ingestion_runs")
          .update({ processed, cursor: pair.at(-1)?.isin })
          .eq("id", id)
      )
    }
    checked(
      await db
        .from("ingestion_runs")
        .update({
          status: "complete",
          completed_at: new Date().toISOString(),
          processed,
        })
        .eq("id", id)
    )
    console.log(JSON.stringify({ job: "fundamentals", processed }))
  } catch (e) {
    await db
      .from("ingestion_runs")
      .update({
        status: "failed",
        completed_at: new Date().toISOString(),
        processed,
        error_code: e instanceof AppError ? e.code : "FUNDAMENTALS_FAILED",
      })
      .eq("id", id)
    throw e
  }
}
async function main() {
  if (!["catalogue", "snapshot", "fundamentals"].includes(job))
    throw new Error("UNKNOWN_JOB")
  if (
    !checked(
      await db.rpc("acquire_ingestion", {
        p_job: job,
        p_owner: lease,
        p_seconds: job === "fundamentals" ? 300 : 660,
      })
    )
  ) {
    console.log("Another job owns the refresh lease.")
    return
  }
  try {
    if (job === "catalogue") await catalogue()
    else if (job === "snapshot") await snapshot()
    else await fundamentalsJob()
  } finally {
    await db.from("ingestion_leases").delete().eq("job", job).eq("owner", lease)
  }
}
main().catch((e) => {
  console.error(
    JSON.stringify({
      job,
      error:
        e instanceof AppError
          ? e.code
          : e instanceof Error && e.message.startsWith("DATABASE_")
            ? e.message
            : "INGESTION_FAILED",
    })
  )
  process.exitCode = 1
})
