import { chromium } from "@playwright/test"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

const base =
  process.env.STOX_MEASURE_URL ??
  "https://stock-market-app-lyart-chi.vercel.app"
const output = process.argv[2]
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext()
const page = await context.newPage()
const results = []
const errors = []
const historyResponses = []
page.on("pageerror", (error) => errors.push(error.message))
page.on("response", (response) => {
  if (
    ["history", "rankings", "ranking-status"].includes(
      new URL(response.url()).searchParams.get("type")
    )
  )
    historyResponses.push({
      path: new URL(response.url()).search,
      status: response.status(),
      cache: response.headers()["x-chart-cache"],
      serverTiming: response.headers()["server-timing"],
    })
})
await page.addInitScript(() => {
  window.startSparklineMeasurement = (startedAt = performance.now()) => {
    const timing = {
      startedAt,
      rowsAt: null,
      allSixAt: null,
    }
    window.sparklineTimings = timing
    const check = () => {
      if (window.sparklineTimings !== timing) return
      const rows = [...document.querySelectorAll(".explore-movers tbody tr")]
      const selected =
        document
          .querySelector(".explore-page")
          ?.getAttribute("data-ranking-scope")
          ?.endsWith(":losers") ??
        new URL(location.href).searchParams.get("sort") === "losers"
      if (
        selected &&
        rows.length === 6 &&
        window.sparklineTimings.rowsAt === null
      )
        window.sparklineTimings.rowsAt = performance.now()
      if (
        selected &&
        rows.length === 6 &&
        rows.every((row) => row.querySelector(".explore-sparkline svg"))
      ) {
        window.sparklineTimings.allSixAt = performance.now()
      } else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  }
  window.startSparklineMeasurement(0)
})
try {
  for (const visit of ["cold", "cached-reload", "returning-selection"]) {
    if (visit === "returning-selection") {
      const movers = page.getByRole("region", {
        name: "Top movers today",
        exact: true,
      })
      await movers.getByRole("button", { name: "Gainers", exact: true }).click()
      await page.waitForURL(/sort=gainers/)
      await page.waitForFunction(
        () => document.querySelectorAll(".explore-movers tbody tr").length === 6
      )
      historyResponses.length = 0
      await page.evaluate(() => window.startSparklineMeasurement())
      await movers.getByRole("button", { name: "Losers", exact: true }).click()
      await page.waitForURL(/sort=losers/)
    } else
      await page.goto(`${base}/?sort=losers`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      })
    await page
      .locator(".explore-movers")
      .scrollIntoViewIfNeeded({ timeout: 45000 })
    let complete = true
    await page
      .waitForFunction(
        () => window.sparklineTimings.allSixAt !== null,
        undefined,
        { timeout: 45000 }
      )
      .catch(() => {
        complete = false
        errors.push(`${visit}: not all six charts appeared within 45 seconds`)
      })
    const result = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".explore-movers tbody tr")]
      const direction = (element) =>
        ["positive", "negative", "neutral"].find((name) =>
          element?.classList.contains(name)
        ) ?? null
      return {
        ...window.sparklineTimings,
        navigationToRowsMs:
          window.sparklineTimings.rowsAt === null
            ? null
            : window.sparklineTimings.rowsAt -
              window.sparklineTimings.startedAt,
        navigationToChartsMs:
          window.sparklineTimings.allSixAt === null
            ? null
            : window.sparklineTimings.allSixAt -
              window.sparklineTimings.startedAt,
        rowsToChartsMs:
          window.sparklineTimings.allSixAt === null
            ? null
            : window.sparklineTimings.allSixAt - window.sparklineTimings.rowsAt,
        rows: rows.map((row) => ({
          stock: row.querySelector("a")?.getAttribute("href"),
          chartDirection: direction(
            row.querySelector(".explore-sparkline svg")
          ),
          dailyDirection: direction(row.querySelector(".market-change")),
          state: row.querySelector(".explore-sparkline")?.textContent.trim(),
          cached:
            row
              .querySelector(".explore-sparkline")
              ?.textContent.includes("Cached") ?? false,
        })),
        history: performance
          .getEntriesByType("resource")
          .filter(
            (r) =>
              ["history", "rankings", "ranking-status"].includes(
                new URL(r.name).searchParams.get("type")
              ) && r.startTime >= window.sparklineTimings.startedAt
          )
          .map((r) => ({
            path: new URL(r.name).search,
            start: r.startTime,
            duration: r.duration,
            serverTiming: r.serverTiming?.map(({ name, duration }) => ({
              name,
              duration,
            })),
          })),
      }
    })
    results.push({
      visit,
      complete,
      ...result,
      responses: historyResponses.splice(0),
    })
    console.log(JSON.stringify(results.at(-1)))
    // Allow the asynchronous cache writes to finish before the persisted-cache visit.
    if (complete)
      await page.waitForFunction(
        () =>
          new Promise((resolve) => {
            const keys = [
              ...document.querySelectorAll(".explore-movers tbody tr a"),
            ].map(
              (a) =>
                `history:v6:${decodeURIComponent(new URL(a.href).pathname.slice(8))}:1D:candles:5`
            )
            const open = indexedDB.open("stox-public-market-v1")
            open.onerror = () => resolve(false)
            open.onsuccess = () => {
              const db = open.result
              const read = db
                .transaction("entries")
                .objectStore("entries")
                .getAllKeys()
              read.onsuccess = () => {
                resolve(keys.every((key) => read.result.includes(key)))
                db.close()
              }
              read.onerror = () => {
                resolve(false)
                db.close()
              }
            }
          }),
        undefined,
        { timeout: 10000 }
      )
  }
} catch (error) {
  errors.push(error.message)
  console.log(JSON.stringify({ error: error.message }))
} finally {
  await browser.close()
}
if (output) {
  await mkdir(dirname(output), { recursive: true })
  await writeFile(
    output,
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        base,
        note: "Guest Chromium, no throttling. Observes SVG insertion, not actual paint. Cache state shared only between these two visits.",
        results,
        errors,
      },
      null,
      2
    ) + "\n"
  )
}
if (errors.length) process.exitCode = 1
