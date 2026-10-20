import ExcelJS from "exceljs"
import { gunzipSync } from "node:zlib"
import { database } from "../lib/stox/data-provider"
import { constituentIsins } from "../lib/stox/membership-import"
const dryRun = process.argv.includes("--dry-run"),
  db = dryRun ? null : database()
async function download(url: string) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(45000),
    headers: { "User-Agent": "Stox personal research membership importer" },
  })
  if (!r.ok) throw new Error(`Membership download failed (${r.status})`)
  return r
}
async function publish(id: string, url: string, date: string, isins: string[]) {
  if (dryRun) {
    console.log(
      JSON.stringify({
        universe: id,
        members: isins.length,
        effective: date,
        dryRun: true,
      })
    )
    return
  }
  const { error } = await db!.rpc("publish_universe", {
    p_universe: id,
    p_source: url,
    p_effective: date,
    p_isins: isins,
  })
  if (error) throw new Error(`Membership publication failed: ${id}`)
  console.log(
    JSON.stringify({ universe: id, members: isins.length, effective: date })
  )
}
const indices: Record<string, [string, number]> = {
  nifty50: ["ind_nifty50list.csv", 50],
  banknifty: ["ind_niftybanklist.csv", 10],
  nifty100: ["ind_nifty100list.csv", 100],
  nifty500: ["ind_nifty500list.csv", 500],
  midcap100: ["ind_niftymidcap100list.csv", 100],
  smallcap100: ["ind_niftysmallcap100list.csv", 100],
  total: ["ind_niftytotalmarket_list.csv", 750],
}
let failed = false
for (const [id, [file, min]] of Object.entries(indices)) {
  try {
    const url = `https://www.niftyindices.com/IndexConstituent/${file}`,
      response = await download(url)
    const effective = response.headers.get("last-modified")
    if (!effective || !Number.isFinite(Date.parse(effective)))
      throw new Error("Source effective date unavailable")
    await publish(
      id,
      url,
      new Date(effective).toISOString().slice(0, 10),
      constituentIsins(await response.text(), min)
    )
  } catch {
    failed = true
    console.error(`${id}: import failed; previous membership retained`)
  }
}
try {
  const page = await (
    await download(
      "https://www.amfiindia.com/otherdata/categorisation-of-stocks"
    )
  ).text()
  const candidates = [
    ...page.matchAll(
      /href="([^"]*AverageMarketCapitalization[^"<>]*\.xlsx)"/gi
    ),
  ].map((m) => m[1])
  const dated = candidates
    .map((url) => {
      const m = url.match(/(\d{2})(Jun|Dec)(\d{4})/i)
      return {
        url,
        date: m
          ? `${m[3]}-${m[2].toLowerCase() === "jun" ? "06" : "12"}-${m[1]}`
          : "",
      }
    })
    .filter((v) => v.date)
    .sort((a, b) => b.date.localeCompare(a.date))
  if (!dated.length) throw new Error("AMFI workbook unavailable")
  const { url, date } = dated[0],
    workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await (await download(url)).arrayBuffer())
  const groups: Record<string, Set<string>> = {
    large: new Set(),
    mid: new Set(),
    small: new Set(),
  }
  for (const sheet of workbook.worksheets)
    sheet.eachRow((row) => {
      const values = Array.from(row.values as ExcelJS.CellValue[], (v) =>
        typeof v === "object" && v && "result" in v
          ? String(v.result ?? "")
          : String(v ?? "")
      )
      const category = values
        .find((v) => /^(Large|Mid|Small)\s*Cap$/i.test(v.trim()))
        ?.toLowerCase()
        .split(/\s/)[0]
      if (category && groups[category])
        for (const v of values)
          if (/^IN[A-Z0-9]{10}$/.test(v.trim())) groups[category].add(v.trim())
    })
  if (
    groups.large.size < 95 ||
    groups.mid.size < 140 ||
    groups.small.size < 500
  )
    throw new Error("Incomplete AMFI classification")
  for (const [id, values] of Object.entries(groups))
    await publish(id, url, date, [...values])
} catch (error) {
  failed = true
  console.error("AMFI: import failed; previous classifications retained")
  if (dryRun) console.error(error)
}
try {
  const url =
    "https://www.bseindices.com/AsiaIndexAPI/api/Codewise_Indices/w?code=16"
  const response = (await (await download(url)).json()) as {
    Table: { TransDate: string; SCRIP_CODE: string; index_Code: number }[]
  }
  if (
    response.Table.length !== 30 ||
    response.Table.some(
      (r) => r.index_Code !== 16 || !Number.isFinite(Date.parse(r.TransDate))
    )
  )
    throw new Error("Invalid Sensex source")
  let bytes = Buffer.from(
    await (
      await download(
        "https://assets.upstox.com/market-quote/instruments/exchange/BSE.json.gz"
      )
    ).arrayBuffer()
  )
  if (bytes[0] === 31 && bytes[1] === 139) bytes = gunzipSync(bytes)
  const master = JSON.parse(bytes.toString()) as {
    exchange_token: string
    isin: string
    segment: string
  }[]
  const isins = response.Table.map(
    (r) =>
      master.find(
        (i) =>
          i.segment === "BSE_EQ" && String(i.exchange_token) === r.SCRIP_CODE
      )?.isin
  )
  if (
    isins.some((i) => !i || !/^IN[A-Z0-9]{10}$/.test(i)) ||
    new Set(isins).size !== 30
  )
    throw new Error("Unmapped Sensex constituent")
  const date = response.Table.map((r) => r.TransDate.slice(0, 10))
    .sort()
    .at(-1)!
  await publish("sensex", url, date, isins as string[])
} catch {
  failed = true
  console.error(
    "Sensex: official import unavailable; previous membership retained"
  )
}
if (failed) process.exitCode = 1
