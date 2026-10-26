import { chromium } from "@playwright/test"
import { writeFile } from "node:fs/promises"

const base =
  process.env.STOX_MEASURE_URL ??
  "https://stock-market-app-lyart-chi.vercel.app"
const instruments = process.argv
  .slice(2)
  .filter((value) => !value.endsWith(".json"))
const output = process.argv.slice(2).find((value) => value.endsWith(".json"))
const keys = instruments.length
  ? instruments
  : [
      "BSE_INDEX|SENSEX",
      "NSE_INDEX|Nifty 50",
      "NSE_INDEX|Nifty Bank",
      "NSE_EQ|INE002A01018",
      "NSE_EQ|INE040A01034",
    ]
const browser = await chromium.launch({ headless: true })
const results = []
try {
  for (const key of keys) {
    const context = await browser.newContext()
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.addInitScript(() => {
      window.chartTimings = {
        mounted: null,
        frameOpportunity: null,
        longTasks: [],
      }
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries())
            window.chartTimings.longTasks.push({
              start: entry.startTime,
              duration: entry.duration,
            })
        }).observe({ type: "longtask", buffered: true })
      } catch {}
      const check = () => {
        if (document.querySelector('[data-testid="price-chart"] canvas')) {
          window.chartTimings.mounted = performance.now()
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              window.chartTimings.frameOpportunity = performance.now()
            })
          )
        } else requestAnimationFrame(check)
      }
      requestAnimationFrame(check)
    })
    try {
      await page.goto(`${base}/stocks/${encodeURIComponent(key)}`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      })
      await page.waitForFunction(
        () => window.chartTimings.frameOpportunity !== null,
        undefined,
        { timeout: 45000 }
      )
      const initial = await page.evaluate(() => ({
        ...window.chartTimings,
        navigation: performance.getEntriesByType("navigation").map((e) => ({
          responseStart: e.responseStart,
          domContentLoaded: e.domContentLoadedEventEnd,
        })),
        resources: performance
          .getEntriesByType("resource")
          .filter(
            (e) =>
              e.name.includes("/api/market") || e.initiatorType === "script"
          )
          .map((e) => ({
            path: new URL(e.name).pathname + new URL(e.name).search,
            start: e.startTime,
            duration: e.duration,
            bytes: e.encodedBodySize,
          })),
      }))
      const ranges = []
      for (const range of ["1W", "1M", "1D", "1W"]) {
        const before = await page.evaluate(
          () => performance.getEntriesByName("stox:chart-selection").length
        )
        const start = await page.evaluate(() => performance.now())
        await page.getByTestId(`chart-range-${range}`).click()
        await page.waitForFunction(
          ({ before, range }) => {
            const entries = performance.getEntriesByName("stox:chart-selection")
            return (
              entries.length > before && entries.at(-1).detail?.range === range
            )
          },
          { before, range },
          { timeout: 45000 }
        )
        const timing = await page.evaluate(async () => {
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          )
          return {
            at: performance.now(),
            dataReadyMs: performance
              .getEntriesByName("stox:chart-selection")
              .at(-1).duration,
          }
        })
        ranges.push({
          range,
          dataReadyMs: timing.dataReadyMs,
          clickToFrameOpportunityMs: timing.at - start,
        })
      }
      results.push({ key, initial, ranges, errors })
      console.log(
        JSON.stringify({
          key,
          mountedMs: Math.round(initial.mounted),
          frameOpportunityMs: Math.round(initial.frameOpportunity),
          scriptBytes: initial.resources
            .filter((r) => r.path.endsWith(".js"))
            .reduce((sum, r) => sum + r.bytes, 0),
          history: initial.resources.filter((r) =>
            r.path.includes("type=history")
          ),
          ranges,
          errors,
        })
      )
    } catch (error) {
      results.push({ key, error: error.message, errors })
      console.log(JSON.stringify(results.at(-1)))
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
if (output)
  await writeFile(
    output,
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        base,
        note: "Two animation frames after chart canvas mount or data readiness indicate a rendering opportunity, not a verified paint timestamp. No throttling. Fresh browser context per instrument.",
        results,
      },
      null,
      2
    ) + "\n"
  )
if (results.some((result) => result.error || result.errors.length))
  process.exitCode = 1
