import { expect, test } from "@playwright/test"
import {
  listings,
  listing,
  bseListing,
  fixtureQuote,
  fixtureCoverage,
  company,
  emptyAccount,
  indices,
} from "../fixtures"
import type { Account } from "../../lib/stox/domain"
import type { Page } from "@playwright/test"

async function selectMarketOption(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}
async function openFilters(page: Page) {
  const trigger = page.getByRole("button", {
    name: "Filters & sort",
    exact: true,
  })
  if (
    (await trigger.isVisible()) &&
    !(await page.getByRole("dialog").isVisible())
  )
    await trigger.click()
}
async function navigateSidebar(page: Page, name: string) {
  const link = page.getByRole("link", { name, exact: true }).first()
  if (!(await link.isVisible()))
    await page
      .getByRole("button", { name: "Toggle Sidebar", exact: true })
      .click()
  await page.getByRole("link", { name, exact: true }).first().click()
}

const feeds = new WeakMap<
  Page,
  { connections: number; updates: number; live: boolean }
>()

async function mockMarket(page: Page) {
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams,
      type = p.get("type") ?? "quotes"
    if (type === "instrument") {
      const i = listings.find((i) => i.key === p.get("key"))
      return route.fulfill({
        status: i ? 200 : 404,
        json: i
          ? { data: i, fundamentals: i.kind === "equity" ? company : null }
          : { error: { message: "Listing not found." } },
      })
    }
    if (type === "history")
      return route.fulfill({
        json: {
          data: [
            {
              time: "2026-10-20T03:45:00Z",
              value: 98,
              open: 97,
              high: 100,
              low: 96,
              close: 98,
              volume: 1000,
            },
            {
              time: "2026-10-20T03:50:00Z",
              value: 100,
              open: 98,
              high: 101,
              low: 97,
              close: 100,
              volume: 1200,
            },
          ],
        },
      })
    if (type === "search" || type === "screen") {
      let items = listings.filter(
        (i) =>
          (type === "search" || i.kind !== "index") &&
          (!p.get("q") ||
            `${i.name} ${i.symbol} ${i.isin}`
              .toLowerCase()
              .includes(p.get("q")!.toLowerCase())) &&
          (!p.get("exchange") || i.exchange === p.get("exchange")) &&
          (!p.get("kind") || i.kind === p.get("kind"))
      )
      if (p.get("priceMin") && Number(p.get("priceMin")) > 100) items = []
      const n = Number(p.get("page") ?? 1)
      return route.fulfill({
        json: {
          data: items.slice((n - 1) * 20, n * 20).map((i) =>
            type === "screen"
              ? {
                  ...i,
                  price: 100,
                  changePct: 2,
                  volume: 12345,
                  pe: 8,
                  pb: 0.9,
                  roe: 15,
                  roce: 12,
                  asOf: new Date().toISOString(),
                  ratiosAt: company.ratiosAt,
                }
              : i
          ),
          total: items.length,
          page: n,
          pageSize: 20,
          coverage: fixtureCoverage,
        },
      })
    }
    const keys = (p.get("keys") ?? "").split(","),
      selected = listings.filter((i) => keys.includes(i.key))
    return route.fulfill({
      json: {
        data: Object.fromEntries(
          selected.map((i) => [i.key, fixtureQuote(i.key)])
        ),
        instruments: selected,
        sessions: {
          NSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
          BSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
        },
      },
    })
  })
}
async function mockAccount(page: Page) {
  const user = {
    id: "00000000-0000-4000-8000-000000000099",
    aud: "authenticated",
    role: "authenticated",
    email: "evaluator@example.test",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-10-19T00:00:00Z",
  }
  const jwt = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url"
    ),
    Buffer.from(
      JSON.stringify({
        sub: user.id,
        exp: Math.floor(Date.now() / 1000) + 3600,
        role: "authenticated",
      })
    ).toString("base64url"),
    "fixture-signature",
  ].join(".")
  await page.route("**/auth/v1/token?grant_type=password", (route) =>
    route.fulfill({
      json: {
        access_token: jwt,
        token_type: "bearer",
        expires_in: 3600,
        refresh_token: "fixture-refresh",
        user,
      },
    })
  )
  await page.route("**/auth/v1/user", (route) => route.fulfill({ json: user }))
  const account: Account = emptyAccount()
  await page.route("**/api/account", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON()
      if (body.action === "watchlist") {
        account.watchlist = body.saved
          ? [...account.watchlist, body.key]
          : account.watchlist.filter((k) => k !== body.key)
      } else {
        const h = account.holdings.find((h) => h.key === body.key)
        if (body.side === "buy") {
          account.cashPaise -= body.quantity * 10000
          if (h) {
            h.quantity += body.quantity
            h.costPaise += body.quantity * 10000
          } else
            account.holdings.push({
              key: body.key,
              quantity: body.quantity,
              costPaise: body.quantity * 10000,
            })
        } else if (h) {
          account.cashPaise += body.quantity * 10000
          h.quantity -= body.quantity
          h.costPaise -= body.quantity * 10000
          account.holdings = account.holdings.filter((h) => h.quantity > 0)
        }
        account.trades.unshift({
          id: body.id,
          key: body.key,
          side: body.side,
          quantity: body.quantity,
          pricePaise: 10000,
          realisedPaise: 0,
          createdAt: new Date().toISOString(),
        })
      }
      return route.fulfill({ json: { ok: true } })
    }
    return route.fulfill({ json: { data: account, instruments: listings } })
  })
}
test.beforeEach(async ({ page }) => {
  const stats = { connections: 0, updates: 0, live: false }
  feeds.set(page, stats)
  await page.routeWebSocket("wss://stox-feed.example/test", (socket) => {
    stats.connections++
    socket.onMessage((bytes) => {
      const request = JSON.parse(String(bytes))
      if (request.type === "ping") {
        socket.send(
          JSON.stringify({
            state: stats.live ? "Live" : "Snapshot",
            priceState: stats.live ? "Live" : "Snapshot",
            heartbeatAt: new Date().toISOString(),
          })
        )
        return
      }
      if (request.type === "update") stats.updates++
      const keys = [...new Set<string>([...(request.keys ?? []), listing.key])]
      socket.send(
        JSON.stringify({
          state: stats.live ? "Live" : "Snapshot",
          priceState: stats.live ? "Live" : "Snapshot",
          quotes: stats.live
            ? Object.fromEntries(
                keys.map((key) => [
                  key,
                  { ...fixtureQuote(key), delivery: "live" },
                ])
              )
            : undefined,
          rankings: stats.live && request.universe ? [listing] : undefined,
          total: 1,
          covered: 1,
          asOf: new Date().toISOString(),
          sessions: {
            NSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
            BSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
          },
        })
      )
    })
  })
  await mockMarket(page)
})

test("shared feed uses one socket through navigation and subscription changes", async ({
  page,
}) => {
  await mockAccount(page)
  const stats = feeds.get(page)!
  stats.live = true
  await page.goto("/auth")
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("heading", { name: "Your portfolio" })
  ).toBeVisible()
  await expect.poll(() => stats.connections).toBe(1)
  await navigateSidebar(page, "Explore")
  await expect(page.getByText(/Live rankings/)).toBeVisible()
  await selectMarketOption(page, "Stock group", "Bank Nifty")
  await expect(page).toHaveURL(/universe=banknifty/)
  await page
    .getByRole("link", { name: "CANARA BANK CANBK NSE", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "CANARA BANK", exact: true })
  ).toBeVisible()
  await page.getByRole("button", { name: "1M", exact: true }).click()
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  expect(stats.connections).toBe(1)
  expect(stats.updates).toBeGreaterThan(1)
})

test("theme shortcut ignores keyless events and still toggles with D", async ({
  page,
}) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem("theme", "light"))
  await page.goto("/screener")
  await page.getByRole("button", { name: "Toggle theme", exact: true }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await page.evaluate(() => {
    window.dispatchEvent(new Event("keydown"))
    const malformed = new Event("keydown")
    Object.defineProperty(malformed, "key", { value: null })
    window.dispatchEvent(malformed)
  })
  await expect(page.locator("html")).toHaveClass(/dark/)
  await page.keyboard.press("d")
  await expect(page.locator("html")).toHaveClass(/light/)
  await page.keyboard.press("Shift+D")
  await expect(page.locator("html")).toHaveClass(/dark/)
  expect(errors).toEqual([])
})
test("full-universe search, exchange distinction and a stock outside the old catalogue", async ({
  page,
}, info) => {
  await page.goto("/")
  await expect(
    page.getByRole("heading", { name: "Explore the market" })
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1
    )
  ).toBe(true)
  await expect(page.getByRole("button", { name: /demo/i })).toHaveCount(0)
  await page.getByRole("button", { name: "Search stocks", exact: true }).click()
  await page.getByLabel("Search instruments").fill("CANBK")
  await expect(
    page.getByRole("button", { name: /CANARA BANK CANBK · NSE/ })
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: /CANARA BANK CANBK · BSE/ })
  ).toBeVisible()
  await page.getByRole("button", { name: /CANARA BANK CANBK · BSE/ }).click()
  await expect(page).toHaveURL(
    new RegExp(encodeURIComponent(bseListing.key).replaceAll("%", "%"))
  )
  await expect(
    page.getByRole("heading", { name: "CANARA BANK", exact: true })
  ).toBeVisible()
  await expect(
    page.getByText("Canara Bank is an Indian banking company.")
  ).toBeVisible()
  await expect(page.locator("body")).not.toContainText("NaN")
  await page.screenshot({
    path: `test-results/stock-${info.project.name}.png`,
    fullPage: true,
  })
})
test("stock groups persist in URLs and chart controls work", async ({
  page,
}) => {
  await page.goto("/")
  await expect(page.getByLabel("Stock group", { exact: true })).toHaveText(
    "Nifty 50"
  )
  await page.getByLabel("Stock group", { exact: true }).focus()
  await page.keyboard.press("Space")
  await page.keyboard.press("b")
  await page.keyboard.press("Enter")
  await expect(page.getByLabel("Stock group", { exact: true })).toHaveText(
    "Bank Nifty"
  )
  await expect(page).toHaveURL(/universe=banknifty/)
  await page.reload()
  await expect(page.getByLabel("Stock group", { exact: true })).toHaveText(
    "Bank Nifty"
  )
  await expect(page.getByText(/Snapshot rankings — as of/)).toBeVisible()
  await page.getByRole("link", { name: "View all matching listings" }).click()
  await expect(page).toHaveURL(/universe=banknifty/)
  await openFilters(page)
  await expect(page.getByLabel("Stock group", { exact: true })).toHaveText(
    "Bank Nifty"
  )
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(
    page.getByRole("img", { name: /Line price chart, 2 candles/ })
  ).toBeVisible()
  await expect(page.getByLabel("Candle interval")).toHaveCount(0)
  await page.getByRole("button", { name: "Candles", exact: true }).click()
  await expect(
    page.getByRole("img", { name: /Candlestick price chart, 2 candles/ })
  ).toBeVisible()
  await expect(page.getByLabel("Candle interval")).toHaveText("5 min")
  await selectMarketOption(page, "Candle interval", "15 min")
  await page.getByRole("button", { name: "Line", exact: true }).click()
  await expect(
    page.getByRole("img", { name: /Line price chart, 2 candles/ })
  ).toBeVisible()
  await page.getByRole("button", { name: "1M", exact: true }).click()
  await expect(page.getByLabel("Candle interval")).toHaveCount(0)
})

test("chart ranges, hover, volume and unavailable states", async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.addInitScript(() => localStorage.setItem("theme", "dark"))
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type") !== "history") return route.fallback()
    const step = Number(p.get("interval")) || 5
    const data = Array.from({ length: Math.floor(375 / step) }, (_, n) => {
      const open = 105 - n * 0.08 + Math.sin(n * 1.7) * 0.6
      const close = open + Math.sin(n * 2.3) * 0.4
      return {
        time: new Date(
          Date.parse("2026-10-19T03:45:00Z") + n * step * 60000
        ).toISOString(),
        open,
        close,
        high: Math.max(open, close) + 0.3,
        low: Math.min(open, close) - 0.3,
        volume: n % 5 === 0 ? 0 : 1000 + n * 40,
      }
    })
    return route.fulfill({ json: { data, sessionDate: "2026-10-19" } })
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  const plot = page.getByRole("img", { name: /Line price chart/ })
  await expect(plot).toBeVisible()
  await expect(page.getByText(/Showing last available session/)).toBeVisible()
  const box = await plot.boundingBox()
  expect(box?.height).toBe(info.project.name === "mobile" ? 300 : 440)
  await plot.scrollIntoViewIfNeeded()
  const lineBounds = await plot.boundingBox()
  await page.mouse.move(
    lineBounds!.x + lineBounds!.width / 2,
    lineBounds!.y + lineBounds!.height / 2
  )
  await expect(page.getByRole("tooltip")).toBeVisible()
  const tipBounds = await page.getByRole("tooltip").boundingBox()
  expect(tipBounds!.x).toBeGreaterThanOrEqual(lineBounds!.x)
  expect(tipBounds!.x + tipBounds!.width).toBeLessThanOrEqual(
    lineBounds!.x + lineBounds!.width
  )
  await page.screenshot({
    path: `test-results/chart-line-${info.project.name}.png`,
    fullPage: true,
  })
  await page.getByRole("button", { name: "Candles", exact: true }).click()
  await page.getByRole("checkbox", { name: "Volume", exact: true }).check()
  await expect(page.getByLabel("Chart values")).toContainText("Vol")
  await page.getByRole("button", { name: "Toggle theme", exact: true }).click()
  await expect(page.locator("html")).toHaveClass(/light/)
  const candles = page.getByRole("img", { name: /Candlestick price chart/ })
  await candles.scrollIntoViewIfNeeded()
  const bounds = await candles.boundingBox()
  await page.mouse.move(
    bounds!.x + bounds!.width * 0.25,
    bounds!.y + bounds!.height * 0.5
  )
  await expect(page.getByLabel("Chart values")).toContainText("O")
  await expect(page.getByRole("tooltip")).toBeVisible()
  await expect(page.getByRole("tooltip")).toContainText("IST")
  await expect(page.getByTestId("chart-marker")).toBeVisible()
  await expect(page.getByTestId("chart-baseline")).toContainText("%")
  await page.mouse.move(0, 0)
  await expect(page.getByRole("tooltip")).toBeHidden()
  if (info.project.name === "mobile") {
    const touch = await page.context().newCDPSession(page)
    const x = bounds!.x + bounds!.width * 0.5
    const y = bounds!.y + bounds!.height * 0.5
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    })
    await expect(page.getByRole("tooltip")).toBeVisible()
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + 20, y }],
    })
    await expect(page.getByTestId("chart-marker")).toBeVisible()
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    })
    await touch.detach()
  }
  await page.screenshot({
    path: `test-results/chart-candles-${info.project.name}.png`,
    fullPage: true,
  })
  for (const range of ["1W", "1M", "3M", "6M", "1Y", "3Y", "5Y", "All"]) {
    const response = page.waitForResponse(
      (r) =>
        r.url().includes("type=history") &&
        new URL(r.url()).searchParams.get("range") === range
    )
    await page.getByRole("button", { name: range, exact: true }).click()
    const result = await response
    expect(new URL(result.url()).searchParams.get("interval")).toBe(
      range === "1W" ? "5" : range === "1M" ? "60" : "day"
    )
    await expect(candles).toBeVisible()
    await expect(page.getByRole("tooltip")).toBeHidden()
    await expect(page.getByLabel("Candle interval")).toHaveCount(0)
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1
    )
  ).toBe(true)
  await page.goto(`/stocks/${encodeURIComponent(indices[0].key)}`)
  await expect(
    page.getByRole("img", { name: /Line price chart/ })
  ).toBeVisible()
  await expect(page.getByLabel("Volume", { exact: true })).toHaveCount(0)
  await page.route("**/api/market*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("type") !== "history")
      return route.fallback()
    return route.fulfill({ json: { data: [] } })
  })
  await page.reload()
  await expect(
    page.getByText("Price history unavailable", { exact: true })
  ).toBeVisible()
  await expect(page.getByRole("img", { name: /price chart/ })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Retry chart" })).toBeVisible()
  await page.route("**/api/market*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("type") !== "history")
      return route.fallback()
    return route.fulfill({
      status: 503,
      json: { error: { message: "History temporarily unavailable" } },
    })
  })
  await page.getByRole("button", { name: "Retry chart" }).click()
  await expect(page.getByText("History temporarily unavailable")).toBeVisible()
  expect(errors).toEqual([])
})

test("cached chart ranges survive delayed requests, reloads and new tabs", async ({
  page,
  context,
}, info) => {
  test.setTimeout(90000)
  let delayAll = false
  const counts: Record<string, number> = {}
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type") !== "history") {
      if (delayAll) await new Promise((resolve) => setTimeout(resolve, 2000))
      return route.fallback()
    }
    const range = p.get("range")!
    counts[range] = (counts[range] ?? 0) + 1
    if (delayAll || range === "1Y" || range === "1M")
      await new Promise((resolve) => setTimeout(resolve, 2000))
    if (range === "3M")
      return route.fulfill({
        status: 401,
        json: {
          error: { code: "TOKEN_EXPIRED", message: "History token expired" },
        },
      })
    const data = Array.from({ length: range === "1D" ? 3 : 5 }, (_, n) => ({
      time: new Date(
        Date.parse("2026-10-20T03:45:00Z") + n * 60000
      ).toISOString(),
      open: 100,
      high: 110,
      low: 90,
      close: 100 + n,
      volume: 100,
    }))
    return route.fulfill({
      json: {
        data,
        cacheUpdatedAt: new Date().toISOString(),
        cacheState: "fresh",
        sessionDate: "2026-10-20",
      },
    })
  })
  await page.goto(`/stocks/${encodeURIComponent(indices[0].key)}`)
  const plot = page.getByRole("img", { name: /Line price chart/ })
  await expect(plot).toHaveAttribute("aria-label", /3 candles/)
  expect(counts["1D"]).toBe(1)
  await page.getByTestId("chart-range-1Y").click()
  await expect(page.getByText(/Showing 1D · Loading 1Y/)).toBeVisible()
  await expect(plot).toHaveAttribute("aria-label", /3 candles/)
  await page.screenshot({
    path: `test-results/chart-range-pending-${info.project.name}.png`,
    fullPage: true,
  })
  await expect(page.getByTestId("chart-range-1D")).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(plot).toHaveAttribute("aria-label", /5 candles/)
  const before = counts["1D"]
  await page.getByTestId("chart-range-1D").click()
  await expect(plot).toHaveAttribute("aria-label", /3 candles/)
  const cachedDuration = await page.evaluate(() => {
    const entries = performance.getEntriesByName(
      "stox:chart-selection"
    ) as PerformanceMeasure[]
    return entries.filter((e) => e.detail?.range === "1D").at(-1)?.duration
  })
  expect(cachedDuration).toBeLessThan(100)
  console.log(
    `${info.project.name}: cached chart range rendered in ${cachedDuration?.toFixed(1)} ms`
  )
  expect(counts["1D"]).toBe(before)
  await page.getByTestId("chart-range-1M").click()
  await expect(page.getByText(/Loading 1M/)).toBeVisible()
  await page.getByTestId("chart-range-1Y").click()
  await expect(plot).toHaveAttribute("aria-label", /5 candles/)
  await page.getByTestId("chart-range-3M").click()
  await expect(page.getByText(/History token expired/)).toBeVisible()
  await expect(plot).toBeVisible()
  await expect(page.getByTestId("chart-range-1Y")).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  delayAll = true
  await page.reload()
  await expect(plot).toHaveAttribute("aria-label", /3 candles/, {
    timeout: 1500,
  })
  await expect(page.getByText(/Cached ·/).first()).toBeVisible()
  await expect(page.getByText("Cached quote", { exact: true })).toBeVisible()
  const tab = await context.newPage()
  await mockMarket(tab)
  await tab.routeWebSocket("wss://stox-feed.example/test", (socket) =>
    socket.onMessage(() => socket.send(JSON.stringify({ state: "Snapshot" })))
  )
  await tab.route("**/api/market*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    return route.fallback()
  })
  await tab.goto(`/stocks/${encodeURIComponent(indices[0].key)}`)
  await expect(
    tab.getByRole("img", { name: /Line price chart, 3 candles/ })
  ).toBeVisible({ timeout: 1500 })
  await expect(tab.getByText(/Cached ·/).first()).toBeVisible()
  await tab.close()
})

test("charts load normally when persistent storage is unavailable", async ({
  page,
}) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.addInitScript(() =>
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new Error("Storage disabled")
      },
    })
  )
  await page.goto(`/stocks/${encodeURIComponent(indices[0].key)}`)
  await expect(
    page.getByRole("img", { name: /Line price chart, 2 candles/ })
  ).toBeVisible()
  await expect(
    page.getByText("Index points · Intraday closing prices", { exact: true })
  ).toBeVisible()
  expect(errors).toEqual([])
})

test("index pages use points and a full-width research layout", async ({
  page,
}, info) => {
  await mockAccount(page)
  await page.addInitScript(() => localStorage.setItem("theme", "dark"))
  await page.goto("/auth")
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("heading", { name: "Your portfolio" })
  ).toBeVisible()
  await page.goto("/")
  for (const i of indices) {
    const card = page.locator(".index-card").filter({ hasText: i.symbol })
    await expect(card).toContainText("100.00")
    await expect(card).not.toContainText("₹")
  }
  for (const i of indices) {
    await page.goto(`/stocks/${encodeURIComponent(i.key)}`)
    const detail = page.getByTestId("index-detail")
    await expect(
      page.getByRole("heading", { name: i.name, exact: true })
    ).toBeVisible()
    await expect(page.getByLabel("Index quote")).toContainText("100.00")
    await expect(page.getByLabel("Index quote")).toContainText("+2.00 (+2.00%)")
    await expect(detail).not.toContainText("₹")
    await expect(
      detail.getByRole("button", { name: "Paper buy", exact: true })
    ).toHaveCount(0)
    await expect(
      detail.getByText("Understand the business", { exact: true })
    ).toHaveCount(0)
    await expect(
      detail.getByText("Index details", { exact: true })
    ).toBeVisible()
    await expect(
      detail.getByText("Index points · Intraday closing prices", {
        exact: true,
      })
    ).toBeVisible()
    const panel = page.getByRole("region", { name: "Index history" })
    const panelBox = await panel.boundingBox()
    const detailBox = await detail.boundingBox()
    expect(panelBox!.width).toBeGreaterThan(detailBox!.width - 2)
    const plot = panel.getByRole("img", { name: /Line price chart/ })
    await plot.scrollIntoViewIfNeeded()
    const box = await plot.boundingBox()
    await page.mouse.move(box!.x + box!.width / 3, box!.y + box!.height / 2)
    await expect(page.getByRole("tooltip")).toBeVisible()
    await expect(page.getByRole("tooltip")).not.toContainText("₹")
    await expect(page.getByTestId("chart-baseline")).not.toContainText("₹")
    await page.getByRole("button", { name: "Candles", exact: true }).click()
    await expect(page.getByLabel("Chart values")).toContainText("O")
    await expect(page.getByLabel("Chart values")).not.toContainText("₹")
    await page.getByRole("button", { name: "1W", exact: true }).click()
    await expect(detail).toContainText("5 minutes closing prices")
    await expect(detail).not.toContainText("₹")
    await page
      .getByRole("button", { name: "Add to watchlist", exact: true })
      .click()
    await expect(
      page.getByRole("button", { name: "Watching", exact: true })
    ).toBeVisible()
    await page
      .getByRole("button", { name: "Toggle theme", exact: true })
      .click()
    await expect(detail).not.toContainText("₹")
    await page.mouse.move(0, 0)
    await detail.screenshot({
      path: `test-results/index-${i.symbol.replaceAll(" ", "-")}-${info.project.name}.png`,
    })
  }
  await page.goto("/watchlists")
  for (const i of indices) {
    const row = page.getByRole("row").filter({
      has: page.getByRole("link", {
        name: `${i.name} ${i.symbol} ${i.exchange}`,
        exact: true,
      }),
    })
    await expect(row).toContainText("100.00")
    await expect(row).not.toContainText("₹")
  }
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(page.getByTestId("stock-detail")).toContainText("₹100.00")
  await expect(
    page.getByRole("button", { name: "Paper buy", exact: true })
  ).toBeVisible()
})

test("quote refreshes keep status visible and price column steady", async ({
  page,
}) => {
  await page.clock.install()
  let requests = 0
  const observedAt = new Date().toISOString()
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type")) return route.fallback()
    requests++
    const keys = (p.get("keys") ?? "").split(","),
      selected = listings.filter((i) => keys.includes(i.key))
    await route.fulfill({
      json: {
        data: Object.fromEntries(
          selected.map((i) => [
            i.key,
            {
              ...fixtureQuote(i.key),
              asOf: observedAt,
              ...(requests === 1 ? { delivery: "live" } : {}),
            },
          ])
        ),
        instruments: selected,
        sessions: {
          NSE: { status: "NORMAL_OPEN", asOf: observedAt },
          BSE: { status: "NORMAL_OPEN", asOf: observedAt },
        },
      },
    })
  })
  await page.goto("/")
  const status = page.getByTestId("quote-status").first()
  await expect(status).toHaveText("Latest quote")
  const before = await status.boundingBox()
  const initialRequests = requests
  await page.clock.fastForward(16000)
  await expect.poll(() => requests).toBeGreaterThan(initialRequests)
  await expect(status).toHaveText("Latest quote")
  const after = await status.boundingBox()
  expect(after!.x).toBeCloseTo(before!.x, 0)
  expect(after!.width).toBe(before!.width)
})

test("shareable screener filters, pagination, and empty results", async ({
  page,
}, info) => {
  await page.goto("/screener?exchange=NSE&sort=volume")
  await expect(
    page.getByRole("heading", { name: "Stock screener" })
  ).toBeVisible()
  await openFilters(page)
  await expect(page.getByLabel("Exchange", { exact: true })).toHaveText("NSE")
  if (await page.getByRole("dialog").isVisible())
    await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  await openFilters(page)
  // Hold the clear navigation open to exercise edits racing its URL update.
  let finishClear!: () => void
  const clearNavigation = new Promise<void>((resolve) => {
    finishClear = resolve
  })
  await page.route("**/screener?*", async (route) => {
    const request = route.request()
    const params = new URL(request.url()).searchParams
    if (request.headers().rsc === "1" && !params.has("exchange")) {
      await clearNavigation
    }
    await route.continue()
  })
  try {
    await page.getByRole("button", { name: "Clear filters" }).click()
    await expect(page.getByLabel("Listing type")).toBeDisabled()
    await expect(
      page.getByRole("button", { name: "Apply filters" })
    ).toBeDisabled()
  } finally {
    finishClear()
  }
  await expect(page).toHaveURL(/\/screener$/)
  await selectMarketOption(page, "Listing type", "ETFs")
  await page.getByRole("button", { name: "Apply filters" }).click()
  await expect(page).toHaveURL(/kind=etf/)
  await expect(
    page.getByRole("link", { name: /NIPPON GOLD ETF/ })
  ).toBeVisible()
  await page.reload()
  await openFilters(page)
  await expect(page.getByLabel("Listing type")).toHaveText("ETFs")
  await page
    .getByRole("button", { name: "Show numeric & sector filters" })
    .click()
  await page.getByLabel("Min price ₹", { exact: true }).fill("10000")
  await page.getByRole("button", { name: "Apply filters" }).click()
  await expect(
    page.getByText("No matching listings", { exact: true })
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1
    )
  ).toBe(true)
  await page.screenshot({
    path: `test-results/screener-${info.project.name}.png`,
    fullPage: true,
  })
})
test("new account is empty; saving and paper trading work outside the old catalogue", async ({
  page,
}) => {
  await mockAccount(page)
  await page.goto("/auth")
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("heading", { name: "Your portfolio" })
  ).toBeVisible()
  await expect(
    page.getByText("Your first investment starts with research")
  ).toBeVisible()
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await page
    .getByRole("button", { name: "Add to watchlist", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Watching", exact: true })
  ).toBeVisible()
  await page.getByRole("button", { name: "Paper buy", exact: true }).click()
  await page.getByLabel("Number of shares").fill("2")
  await page.getByRole("button", { name: "Confirm paper buy" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByRole("button", { name: "Paper sell", exact: true }).click()
  await page.getByLabel("Number of shares").fill("1")
  await page.getByRole("button", { name: "Confirm paper sell" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.goto("/portfolio")
  await expect(page.getByRole("link", { name: /CANBK/ })).toBeVisible()
  await expect(
    page.getByText("Unrealised profit / loss", { exact: true })
  ).toBeVisible()
  await page.goto("/watchlists")
  await expect(
    page.getByRole("link", { name: "CANARA BANK CANBK NSE", exact: true })
  ).toBeVisible()
  await page.goto("/activity")
  await expect(page.getByText("Paper buy", { exact: true })).toBeVisible()
  await expect(page.getByText("Paper sell", { exact: true })).toBeVisible()
})
test("guest access protections and recovery UI", async ({ page, request }) => {
  await page.goto("/auth")
  await page.getByRole("button", { name: "Forgot password?" }).click()
  await expect(
    page.getByRole("heading", { name: "Reset your password" })
  ).toBeVisible()
  expect((await request.get("/api/account")).status()).toBe(401)
  expect((await request.get("/api/health")).status()).toBe(401)
  expect(
    (
      await request.get("/api/market?type=screen&priceMin=200&priceMax=100")
    ).status()
  ).toBe(400)
})

for (const mode of ["dark", "light"] as const) {
  test(`dashboard theme visual review: ${mode}`, async ({ page }, info) => {
    await mockAccount(page)
    await page.goto("/auth")
    await page.getByLabel("Email address").fill("evaluator@example.test")
    await page
      .getByLabel("Password", { exact: true })
      .fill("fixture-password-123")
    await page.getByRole("button", { name: "Sign in", exact: true }).click()
    await expect(
      page.getByRole("heading", { name: "Your portfolio" })
    ).toBeVisible()
    if (
      await page
        .locator("html")
        .evaluate((el, selected) => !el.classList.contains(selected), mode)
    ) {
      await page
        .getByRole("button", { name: "Toggle theme", exact: true })
        .click()
    }
    await expect(page.locator("html")).toHaveClass(new RegExp(mode))
    await page.reload()
    await expect(page.locator("html")).toHaveClass(new RegExp(mode))
    for (const [name, url] of [
      ["explore", "/"],
      ["screener", "/screener"],
      ["portfolio", "/portfolio"],
      ["watchlists", "/watchlists"],
      ["activity", "/activity"],
      ["settings", "/settings"],
      ["auth", "/auth"],
      ["stock", `/stocks/${encodeURIComponent(listing.key)}`],
    ]) {
      await page.goto(url)
      await expect(page.locator("main h1")).toBeVisible()
      await expect(page.getByRole("progressbar")).toHaveCount(0)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        )
      ).toBe(true)
      await page.screenshot({
        path: info.outputPath(`${mode}-${name}.png`),
        fullPage: true,
      })
    }
    await expect(page.locator("canvas").first()).toBeVisible()
    await page.getByRole("button", { name: "Paper buy", exact: true }).click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.screenshot({
      path: info.outputPath(`${mode}-trade.png`),
      fullPage: true,
    })
  })
}

test("sidebar navigation, persistence, and custom controls", async ({
  page,
}, info) => {
  await page.goto("/")
  const toggle = page.getByRole("button", {
    name: "Toggle Sidebar",
    exact: true,
  })
  await toggle.click()
  if (info.project.name === "mobile") {
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByRole("link", { name: "Screener", exact: true }).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(page).toHaveURL(/screener/)
    await openFilters(page)
  } else {
    await expect(page.locator('[data-slot="sidebar"]').first()).toHaveAttribute(
      "data-state",
      "collapsed"
    )
    await page.reload()
    await expect(page.locator('[data-slot="sidebar"]').first()).toHaveAttribute(
      "data-state",
      "collapsed"
    )
    await page.goto("/screener")
  }
  await expect(
    page.locator(
      "main select:visible, main datalist:visible, main input[type=checkbox]:visible"
    )
  ).toHaveCount(0)
  await selectMarketOption(page, "Exchange", "BSE")
  await page.getByRole("button", { name: "Apply filters", exact: true }).click()
  await expect(page).toHaveURL(/exchange=BSE/)
  await expect(page.getByLabel("Active filters")).toContainText("BSE")
})
