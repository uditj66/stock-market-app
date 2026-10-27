import { displayName } from "../../lib/stox/format"
import type { Instrument, ScreenRow } from "../../lib/stox/catalogue"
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
import type {
  Account,
  OrderNotification,
  PaperOrder,
  Quote,
} from "../../lib/stox/domain"
import type { Page, WebSocketRoute } from "@playwright/test"

async function waitForAuthHydration(page: Page) {
  // A click before hydration can be lost while the dev server compiles the page.
  const heading = page.getByRole("heading", {
    name: "Create your Stox account",
    exact: true,
  })
  await expect(async () => {
    if (await heading.isVisible()) return
    await page
      .getByRole("button", { name: "Create an account", exact: true })
      .click({ timeout: 1000 })
    await expect(heading).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15000 })
  await page
    .getByRole("button", { name: "Already have an account?", exact: true })
    .click()
}

async function openOrder(page: Page, side: "buy" | "sell") {
  const name = side === "buy" ? "Buy" : "Sell"
  const mobile = page
    .locator(".stock-mobile-actions")
    .getByRole("button", { name, exact: true })
  await expect
    .poll(
      async () =>
        (await mobile.isVisible()) ||
        (await page
          .getByRole("group", { name: "Order side", exact: true })
          .isVisible())
    )
    .toBe(true)
  if (await mobile.isVisible()) await mobile.click()
  else
    await page
      .getByRole("group", { name: "Order side", exact: true })
      .getByRole("button", { name, exact: true })
      .click()
}

async function selectMarketOption(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}
async function navigateMain(page: Page, name: string) {
  await page.getByRole("link", { name, exact: true }).first().click()
}

const feeds = new WeakMap<
  Page,
  { connections: number; updates: number; live: boolean }
>()
const noticeFixtures = new WeakMap<
  Page,
  {
    events: OrderNotification[]
    add: (
      kind: OrderNotification["kind"],
      order: PaperOrder,
      previous?: PaperOrder
    ) => OrderNotification
  }
>()
const notificationSockets = new WeakMap<
  Page,
  Map<WebSocketRoute, { topic: string; joinRef: string }>
>()
const notificationStats = new WeakMap<
  Page,
  { connections: number; joins: number }
>()
function emitNotification(
  page: Page,
  event: OrderNotification,
  type = "INSERT"
) {
  for (const [socket, binding] of notificationSockets.get(page) ?? [])
    socket.send(
      JSON.stringify([
        binding.joinRef,
        null,
        binding.topic,
        "postgres_changes",
        {
          ids: [1],
          data: {
            schema: "public",
            table: "order_notifications",
            type,
            commit_timestamp: new Date().toISOString(),
            columns: [],
            record: {
              id: Number(event.id),
              user_id: "00000000-0000-4000-8000-000000000099",
              order_id: event.orderId,
              kind: event.kind,
              details: event.details,
              created_at: event.createdAt,
              read_at: event.readAt,
            },
            old_record: {},
            errors: null,
          },
        },
      ])
    )
}

function rankingFixtureStatus(
  generationId = "00000000-0000-4000-8000-000000000101",
  publishedAt = fixtureCoverage.snapshotAt!
) {
  return {
    enabled: true,
    serving: true,
    generationId,
    startedAt: fixtureCoverage.snapshotStartedAt,
    collectedAt: publishedAt,
    publishedAt,
    session: "open",
    delayed: true,
    expected: 8864,
    priced: 8860,
    lastError: null,
    lastAttempt: publishedAt,
    durationMs: 1000,
    providerBytes: 1000,
    storageBytes: 75000000,
    refreshSeconds: 30,
  }
}
function rankingFixtureBundle(
  movers: Instrument[] = listings.filter((i) => i.kind !== "index").slice(0, 6),
  generationId?: string,
  price = 100
) {
  const status = rankingFixtureStatus(generationId)
  const result = (rows: Instrument[]) => ({
    data: rows.map((i): ScreenRow => ({
      ...i,
      price,
      change: 2,
      changePct: 2,
      volume: 12345,
      pe: 8,
      pb: 0.9,
      roe: 15,
      roce: 12,
      ratiosAt: company.ratiosAt,
      asOf: status.publishedAt,
    })),
    total: rows.length,
    page: 1,
    pageSize: rows.length,
    coverage: {
      ...fixtureCoverage,
      snapshotId: status.generationId,
      snapshotAt: status.publishedAt,
    },
    ranking: {
      mode: "snapshot",
      asOf: status.publishedAt,
      universe: "nifty100",
      membershipAt: null,
      source: null,
      coverage: {
        officialCount: rows.length,
        resolvedCount: rows.length,
        pricedCount: rows.length,
        missingISINs: [],
      },
    },
  })
  return {
    status,
    active: result(listings.filter((i) => i.kind === "equity").slice(0, 4)),
    movers: result(movers),
    etfs: result(listings.filter((i) => i.kind === "etf")),
  }
}
async function mockMarket(page: Page) {
  const screenerListings = [
    ...listings,
    ...Array.from({ length: 130 }, (_, n) => ({
      ...listing,
      key: `NSE_EQ|SCREEN${n}`,
      symbol: `SCREEN${n}`,
      name: `Screener Company ${n}`,
    })),
  ]

  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams,
      type = p.get("type") ?? "quotes"
    const discoveryMeta = {
      fetchedAt: new Date().toISOString(),
      asOf: new Date().toISOString(),
      stale: false,
    }
    if (type === "ranking-status")
      return route.fulfill({ json: rankingFixtureStatus() })
    if (type === "rankings")
      return route.fulfill({ json: rankingFixtureBundle() })
    if (type === "news")
      return route.fulfill({
        json: {
          ...discoveryMeta,
          data: Array.from({ length: 6 }, (_, n) => ({
            headline: `Company update ${n + 1}`,
            summary: "Latest company disclosure and market update.",
            url: `https://example.test/news/${n}`,
            publishedAt: new Date(Date.now() - n * 60000).toISOString(),
            instruments: [listing.key],
            companies: [listing],
          })),
        },
      })
    if (type === "mtf")
      return route.fulfill({
        json: {
          ...discoveryMeta,
          data: [
            { instrument: listing, price: 100, changePct: 2, marginSaved: 20 },
          ],
        },
      })
    if (type === "sectors")
      return route.fulfill({
        json: {
          ...discoveryMeta,
          data: Array.from({ length: 8 }, (_, n) => ({
            sector: n ? `Sector ${n}` : "Bank",
            total: 12,
            priced: 10,
            gainers: 6,
            losers: 3,
            unchanged: 1,
            averageChange: n ? -1.2 : 2.3,
          })),
        },
      })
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
      let items = (type === "screen" ? screenerListings : listings).filter(
        (i) =>
          (type === "search" || i.kind !== "index") &&
          (!p.get("q") ||
            `${i.name} ${i.symbol} ${i.isin}`
              .toLowerCase()
              .includes(p.get("q")!.toLowerCase())) &&
          (!p.get("exchange") ||
            p.get("exchange") === "both" ||
            i.exchange === p.get("exchange")) &&
          (!p.get("kind") || i.kind === p.get("kind"))
      )
      if (p.get("priceMin") && Number(p.get("priceMin")) > 100) items = []
      const n = Number(p.get("page") ?? 1),
        size = type === "screen" ? Number(p.get("pageSize") ?? 20) : 20
      return route.fulfill({
        json: {
          data: items.slice((n - 1) * size, n * size).map((i) =>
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
          pageSize: size,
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
async function mockAccount(page: Page, account: Account = emptyAccount()) {
  account.orders ??= []
  account.revision ??= 0
  let sequence = 0
  const events: OrderNotification[] = []
  const add = (
    kind: OrderNotification["kind"],
    order: PaperOrder,
    previous?: PaperOrder
  ) => {
    const event: OrderNotification = {
      id: String(++sequence),
      orderId: order.id,
      kind,
      createdAt: new Date().toISOString(),
      readAt: null,
      details: {
        symbol: listings.find((i) => i.key === order.key)?.symbol ?? "CANBK",
        name: "Canara Bank",
        exchange: order.key.startsWith("BSE") ? "BSE" : "NSE",
        order: structuredClone(order),
        previous: previous ? structuredClone(previous) : null,
      },
    }
    events.unshift(event)
    emitNotification(page, event)
    return event
  }
  noticeFixtures.set(page, { events, add })
  await page.route("**/api/notifications*", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON()
      for (const event of events)
        if (
          !event.readAt &&
          (body.action === "read"
            ? event.id === body.id
            : BigInt(event.id) <= BigInt(body.throughId))
        ) {
          event.readAt = new Date().toISOString()
          emitNotification(page, event, "UPDATE")
        }
    }
    const params = new URL(route.request().url()).searchParams,
      limit = Number(params.get("limit") ?? 10),
      before = params.get("before")
    const selected = events.filter(
      (event) =>
        (!before || BigInt(event.id) < BigInt(before)) &&
        (params.get("unread") !== "true" || !event.readAt)
    )
    return route.fulfill({
      json: {
        data: selected.slice(0, limit),
        unreadCount: events.filter((event) => !event.readAt).length,
        nextCursor: selected.length > limit ? selected[limit - 1].id : null,
        throughId: events[0]?.id ?? null,
      },
    })
  })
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
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON()
      if (body.action === "watchlist") {
        account.watchlist = body.saved
          ? [...new Set([...account.watchlist, body.key])]
          : account.watchlist.filter((k) => k !== body.key)
      } else if (body.action === "cancel") {
        const order = account.orders?.find((o) => o.id === body.id)
        if (order?.status === "open") {
          order.status = "cancelled"
          add("cancelled", order)
        }
      } else if (body.action === "convertToMarket") {
        const order = account.orders?.find((o) => o.id === body.id)
        if (order?.status === "open") {
          const previous = structuredClone(order)
          order.orderType = "market"
          order.limitPricePaise = null
          order.pricePaise = 10000
          order.status = "filled"
          order.orderVersion = (order.orderVersion ?? 0) + 1
          order.updatedAt = new Date().toISOString()
          order.quoteAt = order.updatedAt
          account.trades.unshift({
            id: order.id,
            key: order.key,
            side: order.side,
            quantity: order.quantity,
            pricePaise: 10000,
            realisedPaise: 0,
            createdAt: order.updatedAt,
          })
          add("modified", order, previous)
          add("executed", order)
        }
      } else if (body.action === "modify") {
        const order = account.orders?.find((o) => o.id === body.id)
        if (order?.status === "open") {
          const previous = structuredClone(order)
          order.quantity = body.quantity
          order.limitPricePaise = body.limitPricePaise
          order.orderVersion = (order.orderVersion ?? 0) + 1
          order.updatedAt = new Date().toISOString()
          order.matchAfterAt = order.updatedAt
          add("modified", order, previous)
        }
      } else if (!account.orders?.some((o) => o.id === body.id)) {
        const fills =
          body.orderType !== "limit" ||
          (body.side === "buy"
            ? 10000 <= body.limitPricePaise
            : 10000 >= body.limitPricePaise)
        account.orders!.unshift({
          id: body.id,
          key: body.key,
          side: body.side,
          orderType: body.orderType ?? "market",
          limitPricePaise: body.limitPricePaise ?? null,
          quantity: body.quantity,
          status: fills ? "filled" : "open",
          pricePaise: fills ? 10000 : null,
          quoteAt: fills ? new Date().toISOString() : null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          reason: null,
          orderVersion: 0,
        })
        add("placed", account.orders![0])
        if (fills) add("executed", account.orders![0])
        if (fills) {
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
      }
      account.revision!++
      account.reservedCashPaise = account
        .orders!.filter((o) => o.status === "open" && o.side === "buy")
        .reduce((sum, o) => sum + o.quantity * o.limitPricePaise!, 0)
      account.availableCashPaise = account.cashPaise - account.reservedCashPaise
      for (const holding of account.holdings)
        holding.reservedQuantity = account
          .orders!.filter(
            (o) =>
              o.key === holding.key && o.status === "open" && o.side === "sell"
          )
          .reduce((sum, o) => sum + o.quantity, 0)
      return route.fulfill({
        json: {
          ok: true,
          data: account,
          order: account.orders?.find((o) => o.id === body.id),
          notifications: events.filter((event) => event.orderId === body.id),
        },
      })
    }
    return route.fulfill({ json: { data: account, instruments: listings } })
  })
}
test.beforeEach(async ({ page }) => {
  notificationSockets.set(page, new Map())
  notificationStats.set(page, { connections: 0, joins: 0 })
  await page.routeWebSocket(
    "wss://stox-fixture.supabase.co/realtime/v1/websocket*",
    (socket) => {
      notificationStats.get(page)!.connections++
      socket.onMessage((bytes) => {
        const [joinRef, ref, topic, event, payload] = JSON.parse(String(bytes))
        if (event === "phx_join") {
          notificationStats.get(page)!.joins++
          notificationSockets.get(page)!.set(socket, { topic, joinRef })
          socket.send(
            JSON.stringify([
              joinRef,
              ref,
              topic,
              "phx_reply",
              {
                status: "ok",
                response: {
                  postgres_changes: (
                    payload.config?.postgres_changes ?? []
                  ).map((filter: Record<string, unknown>) => ({
                    ...filter,
                    id: 1,
                  })),
                },
              },
            ])
          )
        } else if (event === "heartbeat" || event === "phx_leave") {
          socket.send(
            JSON.stringify([
              joinRef,
              ref,
              topic,
              "phx_reply",
              { status: "ok", response: {} },
            ])
          )
          if (event === "phx_leave")
            notificationSockets.get(page)?.delete(socket)
        }
      })
      socket.onClose(() => notificationSockets.get(page)?.delete(socket))
    }
  )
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
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("heading", { name: "Holdings", exact: true })
  ).toBeVisible()
  await expect.poll(() => stats.connections).toBe(1)
  await navigateMain(page, "Explore")
  await expect(page.getByText(/Updates every 30 seconds/).first()).toBeVisible()
  const movers = page.getByRole("region", {
    name: "Top movers today",
    exact: true,
  })
  await expect(movers.getByText(/^Prices as of/)).toBeVisible()
  await expect(movers.getByText(/Live rankings|Live prices as of/)).toHaveCount(
    0
  )
  await selectMarketOption(page, "Stock group", "Bank Nifty")
  await expect(page).toHaveURL(/universe=banknifty/)
  await page
    .locator(".explore-movers")
    .getByRole("link", { name: "Canara Bank CANBK NSE", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Canara Bank", exact: true })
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
    page.getByRole("heading", { name: "Explore", exact: true })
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
    page.getByRole("link", { name: /Canara Bank CANBK \(NSE\)/ })
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: /Canara Bank CANBK \(BSE\)/ })
  ).toBeVisible()
  await page.getByRole("link", { name: /Canara Bank CANBK \(BSE\)/ }).click()
  await expect(page).toHaveURL(
    new RegExp(encodeURIComponent(bseListing.key).replaceAll("%", "%"))
  )
  await expect(
    page.getByRole("heading", { name: "Canara Bank", exact: true })
  ).toBeVisible()
  await expect(
    page.getByText("Canara Bank is an Indian banking company.")
  ).toBeVisible()
  await expect(page.locator("body")).not.toContainText("NaN")
  await page.screenshot({
    caret: "initial",
    path: `test-results/stock-${info.project.name}.png`,
    fullPage: true,
  })
})
test("discovery flags delayed snapshot rankings during an open session", async ({
  page,
}) => {
  await page.goto("/")
  for (const name of ["Most active stocks", "Top movers today"]) {
    const section = page.getByRole("region", { name, exact: true })
    await expect(section.getByText(/Updates every 30 seconds/)).toBeVisible()
    await expect(
      section.getByRole("status").filter({ hasText: "Rankings are delayed" })
    ).toBeVisible()
  }
})

test("discovery advances all sections together and refetches rows only for a new generation", async ({
  page,
}) => {
  const first = "00000000-0000-4000-8000-000000000101"
  const second = "00000000-0000-4000-8000-000000000102"
  let generation = first,
    requests = 0
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/market?type=ranking-status", (route) =>
    route.fulfill({ json: rankingFixtureStatus(generation) })
  )
  await page.route("**/api/market?type=rankings&*", async (route) => {
    requests++
    const id =
      new URL(route.request().url()).searchParams.get("generationId") ??
      generation
    if (id === second) await held
    await route.fulfill({
      json: rankingFixtureBundle(undefined, id, id === second ? 200 : 100),
    })
  })
  await page.goto("/")
  const root = page.locator(".explore-page")
  await expect(root).toHaveAttribute("data-ranking-generation", first)
  await page.clock.install()
  await page.clock.fastForward(10001)
  expect(requests).toBe(1)
  generation = second
  await page.clock.fastForward(10001)
  await expect.poll(() => requests).toBe(2)
  await expect(root).toHaveAttribute("data-ranking-generation", first)
  await expect(page.locator(".explore-movers tbody tr").first()).toContainText(
    "₹100.00"
  )
  release()
  await expect(root).toHaveAttribute("data-ranking-generation", second)
  await expect(page.locator(".explore-movers tbody tr").first()).toContainText(
    "₹200.00"
  )
  const active = page.getByRole("region", {
    name: "Most active stocks",
    exact: true,
  })
  await expect(active.locator(".explore-stock-card").first()).toContainText(
    "₹200.00"
  )
})

test("discovery rejects an obsolete group response and recovers an expired generation", async ({
  page,
}) => {
  const first = "00000000-0000-4000-8000-000000000101"
  const second = "00000000-0000-4000-8000-000000000102"
  let generation = first,
    expired = false
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/market?type=ranking-status", (route) =>
    route.fulfill({ json: rankingFixtureStatus(generation) })
  )
  await page.route("**/api/market?type=rankings&*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("universe") === "nifty500") await held
    if (expired && p.get("generationId") === first) {
      generation = second
      return route.fulfill({
        status: 410,
        json: { error: { code: "GENERATION_EXPIRED" } },
      })
    }
    return route.fulfill({
      json: rankingFixtureBundle(
        undefined,
        p.get("generationId") ?? generation,
        p.get("universe") === "total" ? 300 : 100
      ),
    })
  })
  await page.goto("/")
  await expect(page.locator(".explore-movers tbody tr").first()).toBeVisible()
  await selectMarketOption(page, "Stock group", "Nifty 500")
  await selectMarketOption(page, "Stock group", "Nifty Total Market")
  await expect(page.locator(".explore-movers tbody tr").first()).toContainText(
    "₹300.00"
  )
  release()
  await expect(page.locator(".explore-movers tbody tr").first()).toContainText(
    "₹300.00"
  )
  expired = true
  await selectMarketOption(page, "Stock group", "All stocks")
  await expect(page.locator(".explore-page")).toHaveAttribute(
    "data-ranking-generation",
    second
  )
})

test("closed discovery retains one final refresh across the named stock groups", async ({
  page,
}) => {
  await page.route("**/api/market?type=ranking-status", (route) =>
    route.fulfill({
      json: { ...rankingFixtureStatus(), session: "closed", delayed: false },
    })
  )
  await page.goto("/")
  const movers = page.getByRole("region", {
    name: "Top movers today",
    exact: true,
  })
  for (const group of [
    "Nifty 50",
    "Nifty 100",
    "Nifty 500",
    "Nifty Total Market",
    "All stocks",
  ]) {
    await selectMarketOption(page, "Stock group", group)
    await expect(
      movers.getByText(/Market closed · Latest session refresh/)
    ).toBeVisible()
    await expect(page.locator(".explore-page")).toHaveAttribute(
      "data-ranking-generation",
      rankingFixtureStatus().generationId
    )
    await expect(
      movers.getByText(/Live rankings|Updates every 30 seconds/)
    ).toHaveCount(0)
  }
})

test("stock groups persist in URLs and chart controls work", async ({
  page,
}) => {
  await page.goto("/")
  await expect(
    page.getByRole("combobox", { name: "Stock group", exact: true })
  ).toHaveText("Nifty 100")
  await expect(
    page.locator('[data-slot="table-body"] tr').first()
  ).toBeVisible()
  await page.getByRole("combobox", { name: "Stock group", exact: true }).focus()
  await page.keyboard.press("Space")
  await expect(
    page.getByRole("option", { name: "Nifty 100", exact: true })
  ).toBeFocused()
  await page.keyboard.press("b")
  await page.keyboard.press("Enter")
  await expect(
    page.getByRole("combobox", { name: "Stock group", exact: true })
  ).toHaveText("Bank Nifty")
  await expect(page).toHaveURL(/universe=banknifty/)
  await page.reload()
  await expect(
    page.getByRole("combobox", { name: "Stock group", exact: true })
  ).toHaveText("Bank Nifty")
  await expect(
    page
      .getByRole("region", { name: "Top movers today", exact: true })
      .getByText(/Updates every 30 seconds/)
  ).toBeVisible()
  await page.getByRole("link", { name: "View all matching listings" }).click()
  await expect(page).toHaveURL(/universe=banknifty/)
  await expect(
    page.getByRole("combobox", { name: "Stock group", exact: true })
  ).toHaveText("Bank Nifty")
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(
    page.getByRole("img", { name: /Line price chart, 2 candles/ })
  ).toBeVisible()
  await expect(
    page.getByRole("combobox", { name: "Candle interval", exact: true })
  ).toHaveCount(0)
  await page.getByRole("button", { name: "Candles", exact: true }).click()
  await expect(
    page.getByRole("img", { name: /Candlestick price chart, 2 candles/ })
  ).toBeVisible()
  await expect(
    page.getByRole("combobox", { name: "Candle interval", exact: true })
  ).toHaveText("5 min")
  await selectMarketOption(page, "Candle interval", "15 min")
  await page.getByRole("button", { name: "Line", exact: true }).click()
  await expect(
    page.getByRole("img", { name: /Line price chart, 2 candles/ })
  ).toBeVisible()
  await page.getByRole("button", { name: "1M", exact: true }).click()
  await expect(
    page.getByRole("combobox", { name: "Candle interval", exact: true })
  ).toHaveCount(0)
})

test("investor chart session, returns, colors and fixed viewport", async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"))
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type") !== "history") return route.fallback()
    const range = p.get("range")
    return route.fulfill({
      json: {
        data: Array.from({ length: 30 }, (_, n) => ({
          time: new Date(
            Date.parse("2026-10-20T03:45:00Z") + n * 60000
          ).toISOString(),
          open: 100 + (range === "1M" ? -n : n),
          high: 102 + (range === "1M" ? -n : n),
          low: 99 + (range === "1M" ? -n : n),
          close: 101 + (range === "1M" ? -n : n),
          volume: 1000,
          ...(range === "3Y" ? { rangeStartClose: 80 } : {}),
        })),
        sessions: [
          { start: "2026-10-20T03:45:00Z", end: "2026-10-20T10:00:00Z" },
        ],
        sessionDate: "2026-10-20",
      },
    })
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  const plot = page.getByRole("img", { name: /Line price chart/ })
  await expect(plot).toBeVisible()
  await expect(page.getByTestId("chart-return-summary")).toContainText(
    "Return unavailable"
  )
  const colors = await plot.evaluate((el) => {
    const css = getComputedStyle(el)
    return [
      css.getPropertyValue("--chart-up").trim(),
      css.getPropertyValue("--chart-down").trim(),
      getComputedStyle(document.body).backgroundColor,
    ]
  })
  expect(colors).toEqual(["#00b386", "#ff6b3d", "rgb(17, 17, 17)"])
  await plot.scrollIntoViewIfNeeded()
  const bounds = (await plot.boundingBox())!
  // Thirty real minutes occupy only the beginning of a 375-minute session.
  const inspect = () =>
    page.mouse.move(
      bounds.x + bounds.width * 0.04,
      bounds.y + bounds.height * 0.5
    )
  await inspect()
  await expect(page.getByRole("tooltip")).toBeVisible()
  await expect(page.getByTestId("chart-price-date")).toContainText("Inspecting")
  const original = await page.getByRole("tooltip").textContent()
  await page.mouse.wheel(0, -400)
  await plot.scrollIntoViewIfNeeded()
  await inspect()
  await expect(page.getByRole("tooltip")).toHaveText(original!)
  await page.mouse.down()
  await page.mouse.move(
    bounds.x + bounds.width * 0.4,
    bounds.y + bounds.height * 0.5
  )
  await page.mouse.up()
  await inspect()
  await expect(page.getByRole("tooltip")).toHaveText(original!)
  await page.mouse.move(
    bounds.x + bounds.width * 0.7,
    bounds.y + bounds.height * 0.5
  )
  await expect(page.getByRole("tooltip")).toBeHidden()
  await expect(page.getByTestId("chart-price-date")).toContainText(
    "Chart price"
  )
  if (info.project.name === "mobile") {
    const touch = await page.context().newCDPSession(page)
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        {
          x: bounds.x + bounds.width * 0.04,
          y: bounds.y + bounds.height * 0.5,
        },
      ],
    })
    await expect(page.getByRole("tooltip")).toBeVisible()
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    })
    await expect(page.getByRole("tooltip")).toBeHidden()
    await expect(page.getByTestId("chart-price-date")).toContainText(
      "Chart price"
    )
    await touch.detach()
  }
  await page.getByTestId("chart-range-1M").click()
  await expect(page.getByTestId("chart-return-summary")).toContainText(
    "−₹29.00 (28.71%)"
  )
  await expect(
    page.getByTestId("chart-return-summary").locator(".chart-loss")
  ).toHaveCSS("color", "rgb(255, 107, 61)")
  await page.getByTestId("chart-range-1Y").click()
  await expect(page.getByTestId("chart-return-summary")).toContainText(
    "+₹29.00 (28.71%)"
  )
  await expect(page.getByTestId("chart-return-summary")).toContainText("1Y")
  await page.getByTestId("chart-range-3Y").click()
  await expect(page.getByTestId("chart-return-summary")).toContainText(
    "+₹50.00 (62.50%)"
  )
  await page.screenshot({
    path: `test-results/investor-chart-dark-${info.project.name}.png`,
    fullPage: true,
  })
  await page.getByRole("button", { name: "Toggle theme", exact: true }).click()
  await expect(page.locator("html")).toHaveClass(/light/)
  await page.screenshot({
    path: `test-results/investor-chart-light-${info.project.name}.png`,
    fullPage: true,
  })
})

test("chart ranges, hover, volume and unavailable states", async ({
  page,
}, info) => {
  const errors: string[] = []
  const historyResponses = new Map<string, string>()
  page.on("response", (response) => {
    const url = new URL(response.url())
    if (url.searchParams.get("type") === "history" && response.ok())
      historyResponses.set(url.searchParams.get("range")!, response.url())
  })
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
  expect(box?.height).toBe(info.project.name === "mobile" ? 240 : 360)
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
    caret: "initial",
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
  await expect(page.getByTestId("chart-baseline")).toHaveCount(0)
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
    caret: "initial",
    path: `test-results/chart-candles-${info.project.name}.png`,
    fullPage: true,
  })
  for (const range of ["1W", "1M", "3M", "6M", "1Y", "3Y", "5Y", "All"]) {
    await page.getByRole("button", { name: range, exact: true }).click()
    await expect(page.getByTestId(`chart-range-${range}`)).toHaveAttribute(
      "aria-pressed",
      "true"
    )
    await expect.poll(() => historyResponses.has(range)).toBe(true)
    expect(
      new URL(historyResponses.get(range)!).searchParams.get("interval")
    ).toBe(range === "1W" ? "5" : range === "1M" ? "60" : "day")
    await expect(candles).toBeVisible()
    await expect(page.getByRole("tooltip")).toBeHidden()
    await expect(
      page.getByRole("combobox", { name: "Candle interval", exact: true })
    ).toHaveCount(0)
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
  let releaseNetwork!: () => void
  const heldNetwork = new Promise<void>((resolve) => {
    releaseNetwork = resolve
  })
  const counts: Record<string, number> = {}
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type") !== "history") {
      if (delayAll) await heldNetwork
      return route.fallback()
    }
    const range = p.get("range")!
    counts[range] = (counts[range] ?? 0) + 1
    if (delayAll) await heldNetwork
    else if (range === "1Y" || range === "1M")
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
    caret: "initial",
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
  // API responses remain held: cached content must render without them,
  // independently of development-server hydration or module-loading time.
  try {
    await page.reload()
    await expect(plot).toHaveAttribute("aria-label", /3 candles/)
    await expect(page.getByText(/Cached ·/).first()).toBeVisible()
    await expect(page.getByText(/Cached quote · Updated/)).toBeVisible()
    const tab = await context.newPage()
    await mockMarket(tab)
    await tab.routeWebSocket("wss://stox-feed.example/test", (socket) =>
      socket.onMessage(() => socket.send(JSON.stringify({ state: "Snapshot" })))
    )
    await tab.route("**/api/market*", async (route) => {
      await heldNetwork
      return route.fallback()
    })
    await tab.goto(`/stocks/${encodeURIComponent(indices[0].key)}`)
    await expect(
      tab.getByRole("img", { name: /Line price chart, 3 candles/ })
    ).toBeVisible()
    await expect(tab.getByText(/Cached ·/).first()).toBeVisible()
    releaseNetwork()
    await tab.close()
  } finally {
    releaseNetwork()
  }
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
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("heading", { name: "Holdings", exact: true })
  ).toBeVisible()
  await page.goto("/")
  for (const i of indices) {
    const card = page
      .locator(".explore-index-item")
      .filter({ hasText: i.symbol })
    await expect(card).toContainText("100.00")
    await expect(card).not.toContainText("₹")
  }
  for (const i of indices) {
    await page.goto(`/stocks/${encodeURIComponent(i.key)}`)
    const detail = page.getByTestId("index-detail")
    await expect(
      page.getByRole("heading", { name: displayName(i.name), exact: true })
    ).toBeVisible()
    await expect(page.getByLabel("Index quote")).toContainText("100.00")
    // This history fixture is from a prior session; today's quote cannot supply its baseline.
    await expect(page.getByLabel("Index quote")).toContainText(
      "Return unavailable"
    )
    await expect(page.getByTestId("chart-price-date")).toContainText(
      "20 Oct 2026"
    )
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
    await expect(page.getByTestId("chart-baseline")).toHaveCount(0)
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
      caret: "initial",
      path: `test-results/index-${i.symbol.replaceAll(" ", "-")}-${info.project.name}.png`,
    })
  }
  await page.goto("/watchlists")
  for (const i of indices) {
    const row = page.locator(".watchlist-row").filter({
      has: page.getByRole("link", {
        name: `${displayName(i.name)} ${i.symbol} ${i.exchange}`,
        exact: true,
      }),
    })
    await expect(row).toContainText("100.00")
    await expect(row).not.toContainText("₹")
    await expect(
      row.getByRole("button", {
        name: `Buy ${i.symbol} ${i.exchange}`,
        exact: true,
      })
    ).toBeDisabled()
  }
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(page.getByTestId("stock-detail")).toContainText("₹100.00")
  await expect(
    page.getByRole("button", { name: "Buy", exact: true }).first()
  ).toBeVisible()
})

test("quote refreshes keep shared status visible and price column steady", async ({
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
  const status = page.getByTestId("market-status")
  const price = page.locator(".explore-price").first()
  await expect(status).toHaveText("Snapshot")
  const before = await price.boundingBox()
  const initialRequests = requests
  await page.clock.fastForward(16000)
  await expect.poll(() => requests).toBeGreaterThan(initialRequests)
  await expect(status).toHaveText("Snapshot")
  const after = await price.boundingBox()
  expect(after!.x).toBeCloseTo(before!.x, 0)
  expect(after!.width).toBe(before!.width)
})

test("shareable screener filters, pagination, and empty results", async ({
  page,
}, info) => {
  await page.goto("/screener?exchange=NSE&sort=volume&pageSize=25&kind=equity")
  await expect(
    page.getByRole("heading", { name: "Screener", exact: true })
  ).toBeVisible()
  await expect(
    page
      .getByRole("group", { name: "Exchange", exact: true })
      .getByRole("button", { name: "NSE", exact: true })
  ).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  await page.getByRole("button", { name: "Clear all", exact: true }).click()
  await selectMarketOption(page, "Listing type", "ETFs")
  await expect(page).toHaveURL(/kind=etf/)
  await expect(
    page.getByRole("link", { name: /Nippon Gold ETF/ })
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole("combobox", { name: "Listing type", exact: true })
  ).toHaveText("ETFs")
  await page.getByRole("button", { name: "More filters", exact: true }).click()
  await page.getByLabel("Min price ₹", { exact: true }).fill("10000")
  await expect(page).toHaveURL(/priceMin=10000/)
  await page.keyboard.press("Escape")
  await expect(
    page.getByText("No matching listings", { exact: true })
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await page.screenshot({
    path: info.outputPath("screener-empty.png"),
    fullPage: true,
  })
})

test("new account is empty; saving and paper trading work outside the old catalogue", async ({
  page,
}) => {
  await mockAccount(page)
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("heading", { name: "Holdings", exact: true })
  ).toBeVisible()
  await expect(page.getByText("No holdings yet")).toBeVisible()
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await page
    .getByRole("button", { name: "Add to watchlist", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Watching", exact: true })
  ).toBeVisible()
  await openOrder(page, "buy")
  await page.getByLabel("Quantity", { exact: true }).fill("2")
  await page.getByRole("button", { name: "Place buy order" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await openOrder(page, "sell")
  await page.getByLabel("Quantity", { exact: true }).fill("1")
  await page.getByRole("button", { name: "Place sell order" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.goto("/portfolio")
  await expect(page.getByRole("link", { name: /CANBK/ })).toBeVisible()
  await expect(page.getByText("Unrealised P&L", { exact: true })).toBeVisible()
  await page.goto("/watchlists")
  await expect(
    page.getByRole("link", { name: "Canara Bank CANBK NSE", exact: true })
  ).toBeVisible()
  await page.goto("/activity/all")
  await expect(page.getByText("Buy", { exact: true })).toBeVisible()
  await expect(page.getByText("Sell", { exact: true })).toBeVisible()
})
test("guest access protections and recovery UI", async ({ page, request }) => {
  await page.goto("/auth")
  await waitForAuthHydration(page)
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
    await waitForAuthHydration(page)
    await page.getByLabel("Email address").fill("evaluator@example.test")
    await page
      .getByLabel("Password", { exact: true })
      .fill("fixture-password-123")
    await page.getByRole("button", { name: "Sign in", exact: true }).click()
    await expect(
      page.getByRole("heading", { name: "Holdings", exact: true })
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
        caret: "initial",
        path: info.outputPath(`${mode}-${name}.png`),
        fullPage: true,
      })
    }
    await expect(page.locator("canvas").first()).toBeVisible()
    await openOrder(page, "buy")
    await expect(
      info.project.name === "mobile"
        ? page.getByRole("dialog")
        : page.locator(".stock-order-rail")
    ).toBeVisible()
    await page.screenshot({
      caret: "initial",
      path: info.outputPath(`${mode}-trade.png`),
      fullPage: true,
    })
  })
}

test("iteration 4 responsive shell evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(180000)
  const phase = process.env.STOX_POLISH_PHASE ?? "after"
  for (const width of [360, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto("/")
    await expect(
      page.getByRole("heading", { name: "Top movers today" })
    ).toBeVisible()
    await expect(
      page.locator('[data-slot="table-body"] tr').first()
    ).toBeVisible()
    await page.screenshot({
      caret: "initial",
      path: `docs/ui-polish/iteration-8/regression/regression/${phase}-explore-${width}.png`,
      fullPage: true,
    })
    await page.locator(".shell-search").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.screenshot({
      caret: "initial",
      path: `docs/ui-polish/iteration-8/regression/regression/${phase}-search-${width}.png`,
      fullPage: false,
    })
    await page.keyboard.press("Escape")
    await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
    await expect(page.getByTestId("chart-range-1D")).toBeVisible()
    await expect(
      page.getByRole("img", { name: /Line price chart, 2 candles/ })
    ).toBeVisible()
    await page.screenshot({
      caret: "initial",
      path: `docs/ui-polish/iteration-8/regression/regression/${phase}-stock-${width}.png`,
      fullPage: true,
    })
    await page.goto("/auth")
    await waitForAuthHydration(page)
    await expect(page.locator("h1")).toBeVisible()
    await page.screenshot({
      caret: "initial",
      path: `docs/ui-polish/iteration-8/regression/regression/${phase}-auth-${width}.png`,
      fullPage: true,
    })
  }
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto("/")
      await expect(page.locator("html")).toHaveClass(new RegExp(theme))
      await expect(
        page.locator(".explore-table tbody tr").first()
      ).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
      await page.screenshot({
        caret: "initial",
        path: `docs/ui-polish/iteration-8/regression/regression/${phase}-explore-${theme}-${width}.png`,
        fullPage: true,
      })
    }
  }
})

test("shared menus and selected ranges", async ({ page }, info) => {
  await page.setViewportSize({
    width: info.project.name === "mobile" ? 360 : 1280,
    height: 900,
  })
  await page.goto("/")
  for (const name of [
    "Explore",
    "Screener",
    "Watchlist",
    "Holdings",
    "Orders",
  ]) {
    await expect(
      page.getByRole("link", { name, exact: true }).first()
    ).toBeVisible()
  }
  const filter = page.getByRole("combobox", {
    name: "Stock group",
    exact: true,
  })
  const filterWidth = (await filter.boundingBox())!.width
  expect(filterWidth).toBeGreaterThanOrEqual(160)
  expect(filterWidth).toBeLessThanOrEqual(200)
  await filter.focus()
  await page.keyboard.press("Space")
  if (info.project.name === "mobile")
    await expect(page.getByRole("dialog")).toBeVisible()
  else
    expect(
      (await page.locator('[data-slot="select-content"]').boundingBox())!.width
    ).toBeLessThanOrEqual(280)
  await page.keyboard.press("End")
  const lastOption = page.getByRole("option").last()
  await expect(lastOption).toBeFocused()
  await expect(lastOption).toBeInViewport({ ratio: 1 })
  await expect
    .poll(() =>
      lastOption.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const listBox = el.closest('[role="listbox"]')!.getBoundingClientRect()
        const hit = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2
        )
        return (
          box.top >= listBox.top &&
          box.bottom <= listBox.bottom &&
          !!hit &&
          el.contains(hit)
        )
      })
    )
    .toBe(true)
  await page.screenshot({
    caret: "initial",
    path: `docs/ui-polish/iteration-8/regression/regression/after-filter-${info.project.name}.png`,
  })
  await page.keyboard.press("Escape")
  await expect(filter).toBeFocused()
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  const ranges = page.getByRole("group", { name: "Chart time range" })
  const first = page.getByTestId("chart-range-1D")
  await expect(first).toHaveAttribute("aria-pressed", "true")
  await expect(ranges.locator('[aria-pressed="true"]')).toHaveCount(1)
  expect(await first.evaluate((el) => getComputedStyle(el).fontWeight)).toBe(
    "600"
  )
  await first.focus()
  await page.keyboard.press("Space")
  await expect(first).toHaveAttribute("aria-pressed", "true")
  await page.getByTestId("chart-range-1Y").focus()
  await page.keyboard.press("Space")
  await expect(page.getByTestId("chart-range-1Y")).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(
    page.getByText("Intraday closing prices", { exact: true })
  ).toHaveCount(0)
  await expect(ranges.locator('[aria-pressed="true"]')).toHaveCount(1)
})

test("iteration 4 account screens and 200 percent zoom", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(180000)
  await mockAccount(page)
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL(/portfolio/)
  for (const width of [360, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const route of [
      "/portfolio",
      "/watchlists",
      "/activity",
      "/screener",
      "/settings",
    ]) {
      await page.goto(route)
      await expect(page.locator("h1")).toBeVisible()
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth
          )
        )
        .toBe(true)
      await page.screenshot({
        caret: "initial",
        path: `docs/ui-polish/iteration-8/regression/regression/after-${route.slice(1)}-${width}.png`,
        fullPage: true,
      })
    }
  }
  // A 1280x1000 browser at 200% zoom has a 640x500 CSS viewport.
  // CSS zoom alone leaves media queries at 1280px and cannot model reflow.
  await page.setViewportSize({ width: 640, height: 500 })
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      localStorage.setItem("theme", value)
    }, theme)
    for (const route of [
      "/",
      `/stocks/${encodeURIComponent(listing.key)}`,
      "/portfolio",
      "/screener",
    ]) {
      await page.goto(route)
      await expect(page.locator("h1")).toBeVisible()
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth
          )
        )
        .toBe(true)
      await page.screenshot({
        caret: "initial",
        path: `docs/ui-polish/iteration-8/regression/regression/zoom-${theme}-${route === "/" ? "explore" : route.startsWith("/stocks") ? "stock" : route.slice(1)}.png`,
        fullPage: true,
      })
    }
  }
})

test("iteration 2 shell actions and status", async ({ page }, info) => {
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1)
  await expect(
    page.locator(
      ".workspace-status, .eyebrow, .explore-hero, .research-callout"
    )
  ).toHaveCount(0)
  await expect(
    page.locator(".shell-balance").getByText("Paper trading", { exact: true })
  ).toBeVisible()
  const search = page.getByRole("button", {
    name: "Search stocks",
    exact: true,
  })
  await expect(search).toContainText("Search stocks, ETFs…")
  if (info.project.name === "desktop") {
    const width = (await search.boundingBox())!.width
    expect(width).toBeGreaterThanOrEqual(360)
    expect(width).toBeLessThanOrEqual(480)
  } else {
    const nav = page.getByRole("navigation", { name: "Mobile navigation" })
    await expect(nav.getByRole("link")).toHaveCount(5)
    for (const link of await nav.getByRole("link").all()) {
      const rect = (await link.boundingBox())!
      expect(rect.width).toBeGreaterThanOrEqual(44)
      expect(rect.height).toBeGreaterThanOrEqual(44)
    }
  }
  await search.focus()
  await page.keyboard.press("Control+k")
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page.getByLabel("Search instruments")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(search).toBeFocused()
  const status = page.getByTestId("market-status")
  await status.focus()
  await expect(page.getByRole("tooltip")).toContainText("Prices as of")
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Account menu" }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  await expect(page).toHaveURL(/settings/)
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings", exact: true })
  ).toBeVisible()
  await expect(page.getByRole("contentinfo")).toHaveText(
    "Paper trading · No real orders"
  )
})

test("iteration 2 authenticated live status and paper balance", async ({
  page,
}) => {
  await mockAccount(page)
  feeds.get(page)!.live = true
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL(/portfolio/)
  await expect(page.getByTestId("market-status")).toHaveText("Live")
  await page.getByRole("button", { name: "Account menu" }).click()
  await expect(page.getByRole("menu")).toBeVisible()
  await expect(page.getByLabel("Virtual cash", { exact: true })).toHaveText(
    "₹1,00,000.00"
  )
  await expect(
    page.locator(".shell-balance").getByText("Paper trading", { exact: true })
  ).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Account menu" })).toBeFocused()
  feeds.get(page)!.live = false
  await page.route("**/api/market*", async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.get("type") && params.get("type") !== "quotes")
      return route.fallback()
    const keys = (params.get("keys") ?? "").split(",")
    const selected = listings.filter((instrument) =>
      keys.includes(instrument.key)
    )
    await route.fulfill({
      json: {
        data: Object.fromEntries(
          selected.map((instrument) => [
            instrument.key,
            fixtureQuote(instrument.key),
          ])
        ),
        instruments: selected,
        sessions: {
          NSE: { status: "CLOSED", asOf: new Date().toISOString() },
          BSE: { status: "NORMAL_CLOSE", asOf: new Date().toISOString() },
        },
      },
    })
  })
  for (const width of [360, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto("/")
    await expect(page.getByTestId("market-status")).toHaveText("Market closed")
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
  }
})

test("top and mobile navigation and custom controls", async ({
  page,
}, info) => {
  await page.goto("/")
  const nav = page.getByRole("navigation", {
    name:
      info.project.name === "mobile" ? "Mobile navigation" : "Main navigation",
    exact: true,
  })
  await expect(nav).toBeVisible()
  await nav.getByRole("link", { name: "Screener", exact: true }).click()
  await expect(page).toHaveURL(/screener/)
  await page.reload()
  await expect(
    nav.getByRole("link", { name: "Screener", exact: true })
  ).toHaveAttribute("aria-current", "page")
  await expect(page.locator('[data-slot="sidebar"]')).toHaveCount(0)
  await expect(
    page.locator(
      "main select:visible, main datalist:visible, main input[type=checkbox]:visible"
    )
  ).toHaveCount(0)
  await page
    .getByRole("group", { name: "Exchange", exact: true })
    .getByRole("button", { name: "BSE", exact: true })
    .click()
  await expect(page).toHaveURL(/exchange=BSE/)
  await expect(page.getByLabel("Active filters")).toContainText("BSE")
})

test("iteration 3 Explore rows, discovery keyboard and Holdings summary", async ({
  page,
}, info) => {
  await page.goto("/")
  const table = page.locator(".explore-table")
  const row = table.locator("tbody tr").first()
  await expect(row).toBeVisible()
  await expect(table.getByRole("columnheader")).toHaveCount(5)
  await expect(row.getByRole("cell")).toHaveCount(5)
  await expect(row.locator(".explore-price")).toHaveText("₹100.00")
  await expect(row.locator(".market-change")).toHaveText("+₹2.00 (2.00%)")
  await expect(row.getByRole("link").locator("span.text-xs")).toHaveText(
    "CANBK"
  )
  const rowHeight = (await row.boundingBox())!.height
  expect(rowHeight).toBeGreaterThanOrEqual(64)
  expect(rowHeight).toBeLessThanOrEqual(72)
  expect(
    await row
      .locator(".explore-price")
      .evaluate((el) => getComputedStyle(el).fontSize)
  ).toBe("16px")
  expect(
    await row
      .locator(".market-change")
      .evaluate((el) => getComputedStyle(el).fontSize)
  ).toBe("13px")
  const indexCards = page.locator(".explore-index-strip .explore-index-item")
  await expect(indexCards).toHaveCount(3)
  await expect(indexCards.first().locator(".market-change")).toHaveText(
    "+2.00 (2.00%)"
  )
  const heights = await indexCards.evaluateAll((cards) =>
    cards.map((card) => card.getBoundingClientRect().height)
  )
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1)
  await expect(
    page.locator(".explore-holdings > [data-slot=card]")
  ).toHaveCount(1)
  const presets = page.getByRole("group", { name: "Discovery preset" })
  await presets.getByRole("button", { name: "Gainers", exact: true }).focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await expect(
    presets.getByRole("button", { name: "Active", exact: true })
  ).toBeFocused()
  await page.keyboard.press("Space")
  await expect(page).toHaveURL(/sort=volume/)
  await expect(presets.locator('[aria-pressed="true"]')).toHaveCount(1)
  const filter = page.getByRole("combobox", {
    name: "Stock group",
    exact: true,
  })
  if (info.project.name === "desktop") {
    const chips = (await presets.boundingBox())!
    const select = (await filter.boundingBox())!
    expect(Math.abs(select.y - chips.y)).toBeLessThanOrEqual(8)
    expect(select.x).toBeGreaterThan(chips.x + chips.width)
  }
  await page.evaluate(() => scrollTo(0, 0))
  await row.getByRole("link").focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(listing.key)))
})

test("Explore discovery sections, news recovery, sectors and recently viewed", async ({
  page,
}) => {
  let failNews = false
  await page.route("**/api/market?type=news", (route) =>
    failNews
      ? route.fulfill({
          status: 503,
          json: { error: { message: "News temporarily unavailable" } },
        })
      : route.fallback()
  )
  await page.goto("/")
  await expect(
    page.getByRole("combobox", { name: "Stock group", exact: true })
  ).toContainText("Nifty 100")
  await expect(
    page.getByRole("region", { name: "Recently viewed", exact: true })
  ).toHaveCount(0)
  await expect(page.locator(".workspace-footer")).toHaveCount(0)
  const news = page.getByRole("region", {
    name: "Stocks in the news",
    exact: true,
  })
  await expect(news.locator('[data-slot="card"]')).toHaveCount(4)
  await news.getByRole("button", { name: "See more news", exact: true }).click()
  await expect(news.locator('[data-slot="card"]')).toHaveCount(6)
  await expect(
    news.getByRole("link", { name: /Company update 1/ })
  ).toHaveAttribute("rel", "noopener noreferrer")
  await page
    .getByRole("button", { name: "See all sectors", exact: true })
    .click()
  const sheet = page.getByRole("dialog", { name: "All sectors", exact: true })
  await expect(
    sheet.getByRole("link", { name: "Bank", exact: true })
  ).toHaveAttribute("href", "/screener?companies=true&sector=Bank")
  await expect(sheet.locator("tbody tr")).toHaveCount(8)
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("button", { name: "See all sectors", exact: true })
  ).toBeFocused()
  failNews = true
  await page.reload()
  await expect(news.getByRole("alert")).toContainText(
    "News temporarily unavailable"
  )
  await expect(
    page
      .getByRole("region", { name: "MTF-eligible stocks", exact: true })
      .getByText("Margin saved:", { exact: false })
  ).toBeVisible()
  failNews = false
  await news.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(news.locator('[data-slot="card"]')).toHaveCount(4)
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(
    page.getByRole("heading", { name: displayName(listing.name), exact: true })
  ).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("stox:recently-viewed:v1") ?? "[]")
            .length
      )
    )
    .toBe(1)
  await page.goto("/")
  const recent = page.getByRole("region", {
    name: "Recently viewed",
    exact: true,
  })
  await expect(recent.getByRole("link")).toHaveCount(1)
  await expect(recent.getByRole("link")).toHaveAttribute(
    "href",
    `/stocks/${encodeURIComponent(listing.key)}`
  )
  await page.reload()
  await expect(recent.getByRole("link")).toHaveCount(1)
})

test("Explore discovery responsive evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(180000)
  feeds.get(page)!.live = false
  await page.addInitScript(
    (value) =>
      localStorage.setItem("stox:recently-viewed:v1", JSON.stringify(value)),
    [listing, listings[2]]
  )
  for (const theme of ["dark", "light"]) {
    await page.goto("/")
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto("/")
      await expect(page.locator("html")).toHaveClass(new RegExp(theme))
      await expect(
        page
          .getByRole("region", { name: "Stocks in the news", exact: true })
          .locator('[data-slot="card"]')
      ).toHaveCount(4)
      await expect(page.locator(".explore-movers tbody tr")).toHaveCount(6)
      await expect(page.locator(".workspace-footer")).toHaveCount(0)
      await page.locator(".explore-movers").scrollIntoViewIfNeeded()
      await expect(page.locator(".explore-sparkline svg")).toHaveCount(6)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
      const main = (await page.locator(".explore-main").boundingBox())!,
        summary = (await page.locator(".explore-holdings").boundingBox())!
      if (width >= 1200) {
        expect(summary.width).toBe(320)
        expect(summary.x - main.x - main.width).toBe(24)
      } else expect(summary.y + summary.height).toBeLessThanOrEqual(main.y)
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" })
      )
      await page.screenshot({
        path: info.outputPath(`explore-${theme}-${width}.png`),
        fullPage: true,
      })
    }
  }
})

test("Explore watchlist actions, filter transitions and unavailable charts", async ({
  page,
}) => {
  await signIntoPortfolio(page, emptyAccount())
  await page.goto("/")
  const movers = page.getByRole("region", {
    name: "Top movers table",
    exact: true,
  })
  const saved = movers.getByRole("button", {
    name: "Add CANBK NSE to watchlist",
    exact: true,
  })
  await saved.click()
  await expect(
    movers.getByRole("button", {
      name: "Remove CANBK NSE from watchlist",
      exact: true,
    })
  ).toHaveAttribute("aria-pressed", "true")
  const presets = page.getByRole("group", {
    name: "Discovery preset",
    exact: true,
  })
  await presets.getByRole("button", { name: "Losers", exact: true }).click()
  await expect(page).toHaveURL(/sort=losers/)
  await expect(
    presets.getByRole("button", { name: "Losers", exact: true })
  ).toHaveAttribute("aria-pressed", "true")
  await selectMarketOption(page, "Stock group", "Bank Nifty")
  await expect(page).toHaveURL(/universe=banknifty/)
  await page
    .getByRole("link", { name: "View all matching listings", exact: true })
    .click()
  await expect(page).toHaveURL(/screener.*sort=losers.*universe=banknifty/)
  await page.route("**/api/market?type=history*", (route) =>
    route.fulfill({ json: { data: [] } })
  )
  await page.goto("/")
  await movers.scrollIntoViewIfNeeded()
  await expect(
    movers.getByText("Unavailable", { exact: true }).first()
  ).toBeVisible()
  await expect(movers.locator(".explore-sparkline svg")).toHaveCount(0)
})

test("Explore ranking colours stay pinned while current quotes update", async ({
  page,
}) => {
  const rows = listings.slice(0, 6).map((i, n) => ({
    ...i,
    price: 100,
    changePct: n === 4 ? -3 : n === 5 ? null : 2,
  }))
  let changed = false,
    historyCalls = 0
  await page.route("**/api/market?type=rankings*", (route) => {
    const bundle = rankingFixtureBundle(rows)
    bundle.movers.data = bundle.movers.data.map((row, n) => ({
      ...row,
      change: [-2, 2, 0, -2, -3, null][n],
      changePct: rows[n].changePct,
    }))
    return route.fulfill({ json: bundle })
  })
  await page.route("**/api/market?keys=*", (route) => {
    const keys = new URL(route.request().url()).searchParams
      .get("keys")!
      .split(",")
    const changes = [changed ? 2 : -2, 2, 0, null, null, null]
    const percentages = [changed ? 2 : -2, 2, 2, -2, null, null]
    return route.fulfill({
      json: {
        data: Object.fromEntries(
          keys.map((key) => {
            const n = rows.findIndex((i) => i.key === key)
            return [
              key,
              n < 0
                ? fixtureQuote(key)
                : {
                    ...fixtureQuote(key),
                    change: changes[n],
                    changePct: percentages[n],
                  },
            ]
          })
        ),
        instruments: listings.filter((i) => keys.includes(i.key)),
      },
    })
  })
  await page.route("**/api/market?type=history*", (route) => {
    historyCalls++
    const key = new URL(route.request().url()).searchParams.get("key")
    return route.fulfill({
      json: {
        data: (key === rows[1].key ? [105, 100] : [100, 105]).map(
          (close, n) => ({
            time: `2026-10-26T03:${n ? "50" : "45"}:00Z`,
            open: close,
            high: close + 1,
            low: close - 1,
            close,
            volume: null,
          })
        ),
        cacheUpdatedAt: new Date().toISOString(),
        cacheState: "fresh",
      },
    })
  })
  await page.goto("/")
  const movers = page.locator(".explore-movers")
  await movers.scrollIntoViewIfNeeded()
  await expect(movers.locator("svg[role=img]")).toHaveCount(6)
  const colours = [
    "negative",
    "positive",
    "neutral",
    "negative",
    "negative",
    "neutral",
  ]
  for (const [n, colour] of colours.entries()) {
    const row = movers.locator("tbody tr").nth(n)
    await expect(row.locator(".explore-sparkline svg")).toHaveClass(colour)
    await expect(row.locator(".market-change")).toHaveClass(new RegExp(colour))
  }
  await expect(
    movers.locator(".explore-sparkline path").first()
  ).toHaveAttribute("d", "M2.00,26.00 L98.00,2.00")
  const before = historyCalls
  changed = true
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange"))
  )
  await expect(movers.locator(".explore-sparkline svg").first()).toHaveClass(
    "negative"
  )
  expect(historyCalls).toBe(before)
})

test("Explore renders six stale first responses while refresh retries are pending", async ({
  page,
}) => {
  const calls = new Map<string, number>()
  let release!: () => void,
    active = 0,
    maximum = 0
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/market?type=history*", async (route) => {
    const key = new URL(route.request().url()).searchParams.get("key")!
    const count = (calls.get(key) ?? 0) + 1
    calls.set(key, count)
    active++
    maximum = Math.max(maximum, active)
    try {
      if (count > 1) await pending
      else await new Promise((resolve) => setTimeout(resolve, 100))
      await route.fulfill({
        json: {
          data: [100, 102].map((close, n) => ({
            time: `2026-10-26T03:${n ? "50" : "45"}:00Z`,
            open: close,
            high: close + 1,
            low: close - 1,
            close,
            volume: null,
          })),
          sessionDate: "2026-10-26",
          cacheUpdatedAt: new Date().toISOString(),
          cacheState: count === 1 ? "stale" : "fresh",
          retryAfterMs: 10000,
        },
      })
    } finally {
      active--
    }
  })
  try {
    await page.goto("/")
    const movers = page.locator(".explore-movers")
    await movers.scrollIntoViewIfNeeded()
    await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
    await expect(movers.getByText(/Cached ·/)).toHaveCount(0)
    expect(calls.size).toBe(6)
    expect(maximum).toBeLessThanOrEqual(3)
    expect([...calls.values()]).toEqual(Array(6).fill(1))
  } finally {
    release()
  }
})

test("Explore restores all six persisted sparklines while the network is held", async ({
  page,
}, info) => {
  let held = false,
    release!: () => void,
    failed = 0
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/market?type=history*", async (route) => {
    if (held) {
      await pending
      failed++
      return route.fulfill({
        status: 401,
        json: {
          error: { code: "TOKEN_EXPIRED", message: "Refresh unavailable" },
        },
      })
    }
    await route.fulfill({
      json: {
        data: [100, 102].map((close, n) => ({
          time: `2026-10-26T03:${n ? "50" : "45"}:00Z`,
          open: close,
          high: close + 1,
          low: close - 1,
          close,
          volume: null,
        })),
        sessionDate: "2026-10-26",
        cacheUpdatedAt: new Date().toISOString(),
        cacheState: "fresh",
      },
    })
  })
  await page.goto("/")
  const movers = page.locator(".explore-movers")
  await movers.scrollIntoViewIfNeeded()
  await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const open = indexedDB.open("stox-public-market-v1")
            open.onerror = () => reject(open.error)
            open.onsuccess = () => {
              const db = open.result
              const read = db
                .transaction("entries")
                .objectStore("entries")
                .getAllKeys()
              read.onsuccess = () => {
                resolve(
                  read.result.filter((key) =>
                    String(key).startsWith("history:v6:")
                  ).length
                )
                db.close()
              }
              read.onerror = () => {
                db.close()
                reject(read.error)
              }
            }
          })
      )
    )
    .toBe(6)
  held = true
  try {
    await page.reload()
    await movers.scrollIntoViewIfNeeded()
    await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
    await expect(movers.getByText(/Cached ·/)).toHaveCount(0)
    await expect(
      movers.getByRole("status", { name: "Loading chart" })
    ).toHaveCount(0)
    await movers.screenshot({ path: info.outputPath("cached-sparklines.png") })
  } finally {
    release()
  }
  await expect.poll(() => failed).toBe(6)
  await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
  await expect(movers.getByText(/Cached ·/)).toHaveCount(0)
})

test("Explore drops queued old-universe histories during filter changes", async ({
  page,
}) => {
  const old = listings.slice(0, 6),
    next = listings.slice(6, 12)
  const oldKeys = new Set(old.map((i) => i.key))
  const requested: string[] = []
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/market?type=rankings*", (route) => {
    const p = new URL(route.request().url()).searchParams
    const rows = p.get("universe") === "banknifty" ? next : old
    return route.fulfill({
      json: rankingFixtureBundle(rows),
    })
  })
  await page.route("**/api/market?type=history*", async (route) => {
    const key = new URL(route.request().url()).searchParams.get("key")!
    requested.push(key)
    if (oldKeys.has(key)) await pending
    await route.fulfill({
      json: {
        data: oldKeys.has(key)
          ? []
          : [100, 102].map((close, n) => ({
              time: `2026-10-26T03:${n ? "50" : "45"}:00Z`,
              open: close,
              high: close + 1,
              low: close - 1,
              close,
              volume: null,
            })),
        cacheUpdatedAt: new Date().toISOString(),
        cacheState: "fresh",
      },
    })
  })
  try {
    await page.goto("/")
    const movers = page.locator(".explore-movers")
    await movers.scrollIntoViewIfNeeded()
    await expect.poll(() => requested.length).toBe(3)
    await selectMarketOption(page, "Stock group", "Bank Nifty")
    await expect(
      movers.locator("tbody tr").first().getByRole("link")
    ).toHaveAttribute("href", `/stocks/${encodeURIComponent(next[0].key)}`)
    release()
    await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
    expect(requested.filter((key) => oldKeys.has(key))).toHaveLength(3)
  } finally {
    release()
  }
})

test("Explore tolerates blocked recently viewed storage", async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === "stox:recently-viewed:v1") throw new Error("Storage blocked")
      return original.call(this, key, value)
    }
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(
    page.getByRole("heading", { name: displayName(listing.name), exact: true })
  ).toBeVisible()
  await page.goto("/")
  await expect(
    page.getByRole("heading", { name: "Top movers today", exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole("region", { name: "Recently viewed", exact: true })
  ).toHaveCount(0)
})

test("Explore discovery empty, loading and failed modules remain contained", async ({
  page,
}, info) => {
  test.setTimeout(120000)
  let state = "empty",
    release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/market*", async (route) => {
    const type = new URL(route.request().url()).searchParams.get("type")
    if (!["rankings", "screen", "news", "mtf", "sectors"].includes(type ?? ""))
      return route.fallback()
    if (state === "loading") await held
    if (state === "failed")
      return route.fulfill({
        status: 503,
        json: { error: { message: "Research section unavailable" } },
      })
    if (type === "rankings") {
      const bundle = rankingFixtureBundle([])
      return route.fulfill({
        json: {
          ...bundle,
          active: { ...bundle.active, data: [], total: 0 },
          etfs: { ...bundle.etfs, data: [], total: 0 },
        },
      })
    }
    return route.fulfill({
      json: {
        data: [],
        coverage: fixtureCoverage,
        total: 0,
        fetchedAt: new Date().toISOString(),
        asOf: null,
        stale: false,
      },
    })
  })
  for (const theme of ["dark", "light"]) {
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto("/")
      await page.evaluate(
        (value) => localStorage.setItem("theme", value),
        theme
      )
      await page.reload()
      await expect(
        page.getByText("No matching listings", { exact: true })
      ).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
      await page.screenshot({
        path: info.outputPath(`explore-empty-${theme}-${width}.png`),
        fullPage: true,
      })
    }
  }
  state = "failed"
  await page.reload()
  await expect(
    page.getByRole("alert").filter({ hasText: "Research section unavailable" })
  ).toHaveCount(6)
  await expect(
    page.getByRole("heading", { name: "Explore", exact: true })
  ).toBeVisible()
  await page.screenshot({
    path: info.outputPath("explore-failed.png"),
    fullPage: true,
  })
  state = "loading"
  await page.reload()
  await expect(
    page.getByRole("status", { name: "Loading discovery section", exact: true })
  ).toHaveCount(3)
  // A saved empty ranking bundle is still usable while its refresh is held.
  await expect(
    page.getByText("No matching listings", { exact: true })
  ).toBeVisible()
  await page.screenshot({
    path: info.outputPath("explore-loading.png"),
    fullPage: true,
  })
  state = "empty"
  release()
  await expect(
    page.getByText("No matching listings", { exact: true })
  ).toBeVisible()
})

test("stock research matches the flat performance and fundamentals layout", async ({
  page,
}, info) => {
  test.setTimeout(180000)
  await page.route("**/api/market*", async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.get("type") === "instrument")
      return route.fulfill({ json: { data: listing, fundamentals: company } })
    if (params.get("type")) return route.fallback()
    return route.fulfill({
      json: {
        data: {
          [listing.key]: {
            ...fixtureQuote(),
            weekLow: 90,
            weekHigh: 110,
            lowerCircuit: 85,
            upperCircuit: 115,
          },
        },
        instruments: [listing],
      },
    })
  })
  for (const theme of ["dark", "light"]) {
    await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.reload()
    const performance = page.getByRole("region", {
      name: "Performance",
      exact: true,
    })
    const fundamentals = page.getByRole("region", {
      name: "Fundamentals",
      exact: true,
    })
    await expect(performance.locator(".range-marker")).toHaveCount(2)
    await expect(
      page.getByLabel("52-week range").locator(".range-marker")
    ).toHaveAttribute("style", /left: 50%/)
    await expect(performance.locator(".snapshot-metrics > div")).toHaveCount(5)
    await expect(
      performance
        .locator(".snapshot-metrics > div")
        .filter({ hasText: "Lower circuit" })
    ).toContainText("85.00")
    await expect(fundamentals.locator(".stock-fundamental-row")).toHaveCount(11)
    await expect(
      fundamentals
        .locator(".stock-fundamental-row")
        .filter({ hasText: "Sector P/E" })
    ).toContainText("12.60")
    await expect(
      fundamentals
        .locator(".stock-fundamental-row")
        .filter({ hasText: "Market Cap" })
    ).toContainText("Unavailable")
    expect(
      await performance.evaluate((el) => el.getBoundingClientRect().top)
    ).toBeLessThan(
      await fundamentals.evaluate((el) => el.getBoundingClientRect().top)
    )
    await fundamentals
      .getByRole("button", { name: "Fundamentals information" })
      .focus()
    await expect(page.getByRole("tooltip")).toContainText("Unsupported fields")
    await page.keyboard.press("Escape")
    const columns = fundamentals.locator(".stock-fundamentals-grid > dl")
    const a = (await columns.nth(0).boundingBox())!,
      b = (await columns.nth(1).boundingBox())!
    if (info.project.name === "mobile") expect(b.y).toBeGreaterThan(a.y)
    else expect(Math.abs(b.y - a.y)).toBeLessThanOrEqual(1)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
    await performance.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`research-${theme}.png`) })
    await page.evaluate(() => scrollTo(0, 0))
    await page.screenshot({
      path: info.outputPath(`header-chart-${theme}.png`),
    })
    await page.screenshot({
      path: info.outputPath(`full-page-${theme}.png`),
      fullPage: true,
    })
    if (info.project.name === "desktop") {
      await page.setViewportSize({ width: 820, height: 1180 })
      await performance.scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath(`tablet-${theme}.png`) })
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
      await page.setViewportSize({ width: 1280, height: 720 })
    }
  }
})

test("stock performance handles missing ranges and previous-session circuit limits", async ({
  page,
}) => {
  let q: Quote = {
    ...fixtureQuote(),
    low: 100,
    high: 100,
    price: 100,
    weekLow: 110,
    weekHigh: 90,
    lowerCircuit: 85,
    upperCircuit: 115,
    asOf: new Date(Date.now() - 86400000).toISOString(),
  }
  await page.route("**/api/market*", async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.get("type")) return route.fallback()
    return route.fulfill({
      json: { data: { [listing.key]: q }, instruments: [listing] },
    })
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  const performance = page.getByRole("region", {
    name: "Performance",
    exact: true,
  })
  await expect(
    page.getByLabel("Day range").locator(".range-marker")
  ).toHaveAttribute("style", /left: 50%/)
  await expect(
    page.getByLabel("52-week range").locator(".range-marker")
  ).toHaveCount(0)
  await expect(
    performance
      .locator(".snapshot-metrics > div")
      .filter({ hasText: "Lower circuit" })
  ).toContainText("Unavailable")
  q = {
    ...q,
    low: null,
    high: null,
    price: 200,
  }
  await page.reload()
  await expect(
    page.getByLabel("Day range").locator(".range-marker")
  ).toHaveCount(0)
  await expect(page.getByLabel("Day range")).toContainText("Unavailable")
  for (const [price, position] of [
    [97, "0%"],
    [102, "100%"],
    [200, null],
  ] as const) {
    q = { ...q, low: 97, high: 102, price }
    await page.reload()
    const marker = page.getByLabel("Day range").locator(".range-marker")
    if (position)
      await expect(marker).toHaveAttribute("style", `left: ${position};`)
    else await expect(marker).toHaveCount(0)
  }
})

test("stock research errors and loading leave chart controls usable", async ({
  page,
}) => {
  let release: () => void = () => {}
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  let failing = true
  await page.route("**/api/market*", async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.get("type") !== "instrument" || params.get("metadataOnly"))
      return route.fallback()
    await pending
    return failing
      ? route.fulfill({
          status: 503,
          json: { error: { message: "Research temporarily unavailable." } },
        })
      : route.fulfill({ json: { data: listing, fundamentals: null } })
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  const fundamentals = page.getByRole("region", {
    name: "Fundamentals",
    exact: true,
  })
  await expect(fundamentals.locator('[aria-busy="true"]')).toBeVisible()
  await expect(page.getByTestId("chart-range-1W")).toBeEnabled()
  release()
  await expect(
    fundamentals.getByText("Research temporarily unavailable.")
  ).toBeVisible()
  failing = false
  await fundamentals.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(fundamentals.locator('[aria-busy="false"]')).toBeVisible()
  await expect(
    fundamentals.getByText("Research temporarily unavailable.")
  ).toHaveCount(0)
  await expect(
    fundamentals.locator("dd").filter({ hasText: "Unavailable" })
  ).toHaveCount(11)
  await page.getByTestId("chart-range-1W").click()
  await expect(page.getByTestId("chart-range-1W")).toHaveAttribute(
    "aria-pressed",
    "true"
  )
})

test("iteration 4 order validation, ranges and disclosure keyboard", async ({
  page,
}, info) => {
  let marketPhase = "open"
  await mockAccount(page)
  await page.route("**/api/market*", async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.get("type") === "instrument")
      return route.fulfill({
        json: {
          data: listing,
          fundamentals: {
            ...company,
            description: `${company.description} `.repeat(30),
          },
        },
      })
    if (params.get("type")) return route.fallback()
    const selected = listings.filter((i) =>
      (params.get("keys") ?? "").split(",").includes(i.key)
    )
    return route.fulfill({
      json: {
        data: Object.fromEntries(
          selected.map((i) => [
            i.key,
            {
              ...fixtureQuote(i.key),
              weekLow: 90,
              weekHigh: 110,
              ...(marketPhase === "stale"
                ? { asOf: new Date(Date.now() - 120000).toISOString() }
                : {}),
            },
          ])
        ),
        instruments: selected,
        sessions: {
          NSE: {
            status: marketPhase === "closed" ? "CLOSED" : "NORMAL_OPEN",
            asOf: new Date().toISOString(),
          },
          BSE: {
            status: marketPhase === "closed" ? "CLOSED" : "NORMAL_OPEN",
            asOf: new Date().toISOString(),
          },
        },
      },
    })
  })
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL(/portfolio/)
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(page.locator(".stock-main-price")).toHaveCount(1)
  await expect(page.locator(".stock-range")).toHaveCount(2)
  await expect(
    page.getByLabel("52-week range").locator(".range-marker")
  ).toHaveAttribute("style", /left: 50%/)
  const more = page.getByRole("button", { name: "Read more", exact: true })
  await more.focus()
  await page.keyboard.press("Enter")
  await expect(
    page.getByRole("button", { name: "Read less", exact: true })
  ).toHaveAttribute("aria-expanded", "true")
  const details = page.getByRole("button", {
    name: "Listing details",
    exact: true,
  })
  await details.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByText(listing.isin!, { exact: true })).toBeVisible()
  await page
    .getByRole("button", { name: "P/E definition", exact: true })
    .focus()
  await expect(page.getByRole("tooltip")).toContainText("earnings per share")
  await openOrder(page, "buy")
  const quantity = page.getByLabel("Quantity", { exact: true })
  await quantity.fill("0")
  await expect(quantity).toHaveAttribute("aria-invalid", "true")
  await expect(
    page.getByRole("button", { name: "Place buy order" })
  ).toBeDisabled()
  await quantity.fill("1001")
  await expect(
    page.getByText("Not enough virtual cash. Reduce the quantity.")
  ).toBeVisible()
  await quantity.fill("1")
  await expect(
    page.getByRole("button", { name: "Place buy order" })
  ).toBeEnabled()
  await expect(
    page
      .getByRole("group", { name: "Order price type", exact: true })
      .getByRole("button", { name: "Limit", exact: true })
  ).toBeEnabled()
  await expect(
    page
      .getByRole("group", { name: "Order price type", exact: true })
      .getByRole("button", { name: "Market", exact: true })
  ).toHaveAttribute("aria-pressed", "true")
  await page
    .getByRole("group", { name: "Order side", exact: true })
    .getByRole("button", { name: "Sell", exact: true })
    .click()
  await expect(
    page.getByText(
      "Not enough available shares. Open sell orders reserve shares."
    )
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Place sell order" })
  ).toBeDisabled()
  await page.screenshot({
    caret: "initial",
    path: `docs/ui-polish/iteration-8/regression/regression/order-validation-${info.project.name}.png`,
  })
  if (info.project.name === "mobile") {
    await page.keyboard.press("Escape")
    await expect(
      page
        .locator(".stock-mobile-actions")
        .getByRole("button", { name: "Sell", exact: true })
    ).toBeFocused()
  }
  marketPhase = "closed"
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await openOrder(page, "buy")
  await expect(
    page.getByText("The regular NSE session is closed or unavailable.")
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Place buy order" })
  ).toBeDisabled()
  marketPhase = "stale"
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await openOrder(page, "buy")
  await expect(
    page.getByText("Waiting for a current, verifiable quote.")
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Place buy order" })
  ).toBeDisabled()
})

test("iteration 4 authenticated order evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(180000)
  await mockAccount(page)
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL(/portfolio/)
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
      await expect(
        page.getByRole("img", { name: /Line price chart, 2 candles/ })
      ).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
      await page.screenshot({
        caret: "initial",
        path: `docs/ui-polish/iteration-8/regression/regression/authenticated-stock-${theme}-${width}.png`,
        fullPage: true,
      })
      await openOrder(page, "buy")
      await expect(page.getByLabel("Quantity", { exact: true })).toBeVisible()
      if (width < 768)
        await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1")
      await page.screenshot({
        caret: "initial",
        path: `docs/ui-polish/iteration-8/regression/regression/order-${theme}-${width}.png`,
      })
      if (width < 768) await page.keyboard.press("Escape")
    }
  }
})

async function signIntoPortfolio(page: Page, account: Account) {
  await mockAccount(page, account)
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL(/portfolio/)
  await expect(page.getByText("No account data yet")).toHaveCount(0)
}

function portfolioFixture(): Account {
  return {
    ...emptyAccount(),
    cashPaise: 9940000,
    holdings: [
      { key: listing.key, quantity: 2, costPaise: 18000 },
      { key: bseListing.key, quantity: 2, costPaise: 22000 },
      { key: listings[2].key, quantity: 2, costPaise: 20000 },
    ],
    snapshots: [
      { time: "2026-10-20T09:00:00Z", value: 99900 },
      { time: "2026-10-21T09:00:00Z", value: 100000 },
    ],
  }
}

test("iteration 5 portfolio responsive evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(240000)
  const phase = process.env.STOX_POLISH_PHASE ?? "after"
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  for (const state of ["empty", "populated"]) {
    if (state === "populated") Object.assign(account, portfolioFixture())
    for (const theme of ["dark", "light"]) {
      await page.evaluate(
        (value) => localStorage.setItem("theme", value),
        theme
      )
      for (const width of [360, 768, 1280, 1920]) {
        await page.setViewportSize({ width, height: 1000 })
        await page.goto("/portfolio")
        await expect(page.locator("h1")).toBeVisible()
        await expect(page.locator(".workspace-footer")).toHaveCount(0)
        if (state === "populated")
          await expect(
            page.getByRole("link", { name: /Canara Bank CANBK NSE/ })
          ).toBeVisible()
        else await expect(page.getByText("No holdings yet")).toBeVisible()
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth
            )
          )
          .toBe(true)
        const main = (await page.locator(".portfolio-primary").boundingBox())!
        const rail = (await page
          .getByRole("complementary", { name: "Account analytics" })
          .boundingBox())!
        if (width >= 1200) {
          expect(rail.width).toBe(360)
          expect(rail.x - main.x - main.width).toBe(24)
          expect(rail.y).toBe(main.y)
        } else {
          expect(rail.y).toBeGreaterThanOrEqual(main.y + main.height)
          expect(rail.x).toBe(main.x)
        }
        await page.screenshot({
          path: info.outputPath(
            `${phase}-holdings-${state}-${theme}-${width}.png`
          ),
          fullPage: true,
        })
      }
    }
  }
})

test("iteration 5 portfolio empty, single observation and keyboard tooltips", async ({
  page,
}, info) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await expect(
    page.getByRole("heading", { name: "Holdings", exact: true })
  ).toBeVisible()
  await expect(page.locator(".portfolio-summary")).toHaveCount(1)
  await expect(page.locator(".portfolio-allocation")).toHaveCount(0)
  await expect(page.locator(".portfolio-history-empty")).toHaveCSS(
    "height",
    "192px"
  )
  await expect(
    page.getByRole("link", { name: "Explore stocks", exact: true })
  ).toHaveAttribute("href", "/")
  const summary = page.locator(".portfolio-summary")
  await expect(summary.locator("dd.neutral")).toHaveCount(2)
  await expect(summary.locator("dd.positive, dd.negative")).toHaveCount(0)
  await expect(summary).not.toContainText("+₹0.00")
  const infoButton = page.getByRole("button", {
    name: "Current value definition",
    exact: true,
  })
  await page.getByRole("link", { name: "Trade history", exact: true }).focus()
  await page.keyboard.press("Tab")
  await expect(infoButton).toBeFocused()
  await expect(page.locator('[role="tooltip"][data-open]')).toContainText(
    "plus total virtual cash, including reserved cash"
  )
  await page.keyboard.press("Escape")
  await expect(page.locator('[role="tooltip"][data-open]')).toHaveCount(0)
  await expect(infoButton).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(
    page.getByRole("button", { name: "Invested definition", exact: true })
  ).toBeFocused()
  if (info.project.name === "mobile") {
    const box = (await infoButton.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  account.snapshots.push({ time: "2026-10-20T09:00:00Z", value: 100000 })
  await page.reload()
  await expect(
    page.getByText("More history needed", { exact: true })
  ).toBeVisible()
  await expect(page.locator(".portfolio-history-empty")).toHaveCSS(
    "height",
    "192px"
  )
  await expect(
    page.getByRole("img", { name: /Recorded account value:/ })
  ).toHaveCount(0)
  await page
    .getByRole("button", {
      name: "Recorded account value details",
      exact: true,
    })
    .focus()
  await expect(page.locator('[role="tooltip"][data-open]')).toContainText(
    "once every five minutes"
  )
  await page.keyboard.press("Escape")
  await page.getByRole("link", { name: "Explore stocks", exact: true }).focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL("/")
})

test("iteration 5 portfolio returns, allocation and whole row links", async ({
  page,
}) => {
  await signIntoPortfolio(page, portfolioFixture())
  const table = page.locator(".portfolio-holdings")
  await expect(table.getByRole("columnheader")).toHaveText([
    "Company",
    "Market price (1D %)",
    "Returns (₹ and %)",
    "Current / Invested",
  ])
  await expect(page.locator(".portfolio-total")).toHaveText("₹1,00,000.00")
  const rows = table.locator("tbody tr")
  await expect(rows).toHaveCount(3)
  await expect(rows.first().getByRole("link")).toContainText(
    "2 shares · Avg. ₹90.00"
  )
  await expect(page.locator(".workspace-footer")).toHaveCount(0)
  await expect(rows.nth(0).locator("td").nth(2)).toContainText("+₹20.00")
  await expect(rows.nth(1).locator("td").nth(2)).toContainText("-₹20.00")
  await expect(
    rows.nth(2).locator("td").nth(2).locator(".neutral")
  ).toHaveCount(2)
  await expect(rows.nth(0).locator("td").nth(1)).toContainText("₹100.00")
  await expect(rows.nth(0).locator("td").nth(3)).toContainText("₹180.00")
  await expect(page.locator(".portfolio-allocation-track").first()).toHaveCSS(
    "height",
    "8px"
  )
  await expect(
    page.getByRole("img", { name: /Recorded account value: 2 observations/ })
  ).toBeVisible()
  for (const row of await rows.all())
    expect((await row.boundingBox())!.height).toBe(64)
  await expect(
    page.locator(".portfolio-allocation-track > div").first()
  ).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  const link = rows.first().getByRole("link")
  await link.focus()
  await expect(link).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/stocks/)
  await expect(page.locator(".workspace-footer")).toBeVisible()
  await page.goto("/portfolio")
  const lastCell = page
    .locator(".portfolio-holdings tbody tr")
    .first()
    .locator("td")
    .last()
  await lastCell.scrollIntoViewIfNeeded()
  const cellBox = (await lastCell.boundingBox())!
  await page.mouse.click(
    cellBox.x + cellBox.width / 2,
    cellBox.y + cellBox.height / 2
  )
  await expect(page).toHaveURL(/stocks/)
})

test("iteration 5 portfolio unavailable prices, stale quotes and zoom reflow", async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const account = portfolioFixture()
  let unavailable = true
  const longName =
    "A Very Long Company Name With Several Words And A Complete Qualifier (India) Ltd"
  await page.route("**/api/market*", async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.get("type") && params.get("type") !== "quotes")
      return route.fallback()
    const keys = (params.get("keys") ?? "").split(",")
    return route.fulfill({
      json: {
        data: Object.fromEntries(
          keys.filter(Boolean).map((key) => [
            key,
            {
              ...fixtureQuote(key),
              price: unavailable && key === listing.key ? null : 100,
              changePct: unavailable && key === listing.key ? null : 2,
              asOf: "2026-10-19T09:00:00Z",
            },
          ])
        ),
        instruments: listings.map((i) =>
          i.key === listing.key ? { ...i, name: longName } : i
        ),
      },
    })
  })
  await signIntoPortfolio(page, account)
  await expect(
    page.getByText("Valuation is incomplete", { exact: true })
  ).toBeVisible()
  await expect(page.locator(".portfolio-total")).toHaveText("—")
  await expect(
    page.getByText("Allocation requires complete prices.")
  ).toBeVisible()
  await expect(page.locator(".portfolio-allocation-track")).toHaveCount(0)
  const row = page.locator(".portfolio-holdings tbody tr").first()
  await expect(row.locator("td").nth(1)).toHaveText("——")
  await expect(row.locator("td").nth(2)).toHaveText("——")
  await page
    .getByRole("button", { name: "Realised P&L definition", exact: true })
    .focus()
  await page.keyboard.press("Tab")
  await expect(page.locator('[role="tooltip"][data-open]')).toContainText(
    "Some quotes are stale"
  )
  await page.keyboard.press("Escape")
  unavailable = false
  await page.reload()
  await expect(
    page.getByText("Valuation is incomplete", { exact: true })
  ).toHaveCount(0)
  await expect(page.locator(".portfolio-allocation-track")).toHaveCount(4)
  await expect(
    page.locator(".portfolio-holding-link [title]").first()
  ).toHaveAttribute("title", displayName(longName))
  await expect(page.locator(".portfolio-holdings tbody tr").first()).toHaveCSS(
    "height",
    "64px"
  )
  // Reflow equivalent of a 1280x1000 viewport at 200%; browser zoom UI is not automated.
  await page.setViewportSize({ width: 640, height: 500 })
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.reload()
    await expect(page.locator(".portfolio-total")).toHaveText("₹1,00,000.00")
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
    await page.screenshot({
      path: info.outputPath(`holdings-zoom-${theme}-${info.project.name}.png`),
      fullPage: true,
    })
  }
})

test("iteration 5 long holdings table sticky header and contrast", async ({
  page,
}, info) => {
  const account = portfolioFixture()
  account.holdings = listings
    .filter((i) => i.kind !== "index")
    .map((i) => ({ key: i.key, quantity: 2, costPaise: 20000 }))
  await signIntoPortfolio(page, account)
  const scroll = page.getByRole("region", {
    name: "Holdings table",
    exact: true,
  })
  await scroll.scrollIntoViewIfNeeded()
  await scroll.evaluate((el) => {
    el.scrollTop = 200
  })
  const header = scroll.getByRole("columnheader", {
    name: "Company",
    exact: true,
  })
  const scrollBox = (await scroll.boundingBox())!
  expect(
    Math.abs((await header.boundingBox())!.y - scrollBox.y)
  ).toBeLessThanOrEqual(1)
  const last = page.locator(".portfolio-holding-link").last()
  await last.focus()
  const lastBox = (await last.boundingBox())!
  expect(lastBox.y).toBeGreaterThanOrEqual(
    (await header.boundingBox())!.y + (await header.boundingBox())!.height
  )
  const measurements = []
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.reload()
    await expect(page.locator(".portfolio-summary")).toBeVisible()
    const values = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement)
      const probe = document.createElement("span")
      document.body.append(probe)
      function rgb(token: string) {
        probe.style.color = root.getPropertyValue(token)
        return getComputedStyle(probe)
          .color.match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
      }
      function luminance(rgb: number[]) {
        const c = rgb
          .map((v) => v / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
      }
      function ratio(a: number[], b: number[]) {
        const x = luminance(a),
          y = luminance(b)
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
      }
      const results = ["--text-muted", "--gain", "--loss", "--neutral"].flatMap(
        (token) =>
          ["--bg", "--surface"].map((background) => ({
            token,
            background,
            ratio: ratio(rgb(token), rgb(background)),
          }))
      )
      probe.remove()
      return results
    })
    for (const value of values) expect(value.ratio).toBeGreaterThanOrEqual(4.5)
    measurements.push({ theme, values })
  }
  const { writeFile } = await import("node:fs/promises")
  await writeFile(
    `docs/ui-polish/iteration-8/regression/regression/portfolio/contrast-${info.project.name}.json`,
    JSON.stringify(measurements, null, 2)
  )
})

test("iteration 6 watchlist responsive evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(180000)
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  const phase = process.env.STOX_POLISH_PHASE ?? "after"
  for (const state of ["empty", "populated"]) {
    if (state === "populated")
      account.watchlist = [listing.key, bseListing.key, listings[2].key]
    for (const theme of ["dark", "light"]) {
      await page.evaluate(
        (value) => localStorage.setItem("theme", value),
        theme
      )
      for (const width of [360, 768, 1280, 1920]) {
        await page.setViewportSize({ width, height: 1000 })
        await page.goto("/watchlists")
        await expect(page.locator("h1")).toBeVisible()
        if (state === "empty")
          await expect(
            page.getByText("Your watchlist is empty", { exact: true })
          ).toBeVisible()
        else
          await expect(
            page.getByRole("link", {
              name: "Canara Bank CANBK NSE",
              exact: true,
            })
          ).toBeVisible()
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth
            )
          )
          .toBe(true)
        await page.screenshot({
          path: `docs/ui-polish/iteration-8/regression/regression/watchlist/${phase}-${state}-${theme}-${width}.png`,
          fullPage: true,
        })
      }
    }
  }
})

test("iteration 6 inline add, duplicate prevention, removal and Undo", async ({
  page,
}) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.goto("/watchlists")
  await expect(
    page.getByRole("heading", { name: "Watchlist", exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: "Explore stocks", exact: true })
  ).toBeVisible()
  const search = page.getByLabel("Search and add stocks", { exact: true })
  await search.fill("CANBK")
  const results = page.getByRole("region", {
    name: "Search results",
    exact: true,
  })
  const add = results.getByRole("button", {
    name: "Add CANBK NSE",
    exact: true,
  })
  await add.click()
  await expect(
    results.getByRole("button", { name: "Saved CANBK NSE", exact: true })
  ).toBeDisabled()
  await expect.poll(() => account.watchlist).toEqual([listing.key])
  await results
    .getByRole("button", { name: "Add CANBK BSE", exact: true })
    .click()
  await expect.poll(() => account.watchlist.length).toBe(2)
  await search.focus()
  await page.keyboard.press("Escape")
  await expect(results).toHaveCount(0)
  const saved = page.getByRole("region", { name: "Saved stocks", exact: true })
  await expect(
    saved.getByRole("link", { name: "Canara Bank CANBK NSE", exact: true })
  ).toBeVisible()
  await page
    .getByRole("button", {
      name: "Remove CANBK NSE from watchlist",
      exact: true,
    })
    .click()
  await expect(
    saved.getByRole("link", { name: "Canara Bank CANBK NSE", exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByText("Removed from watchlist", { exact: true })
  ).toHaveCount(1)
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect
    .poll(() => account.watchlist.filter((key) => key === listing.key).length)
    .toBe(1)
  await expect(
    saved.getByRole("link", { name: "Canara Bank CANBK NSE", exact: true })
  ).toBeVisible()
  await expect(
    page.getByText("Restored to watchlist", { exact: true })
  ).toBeVisible()
})

test("watchlist deletion keeps focus in the sorted list and Undo restores it", async ({
  page,
}) => {
  const account = emptyAccount()
  account.watchlist = [
    listing.key,
    bseListing.key,
    listings[2].key,
    listings[3].key,
  ]
  await signIntoPortfolio(page, account)
  await page.goto("/watchlists")
  const search = page.getByLabel("Search and add stocks", { exact: true })
  await search.fill("CANBK")
  await page.keyboard.press("Escape")
  // Use a visibly different order from the name default.
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type") && p.get("type") !== "quotes") return route.fallback()
    const selected = listings.filter((i) =>
      (p.get("keys") ?? "").split(",").includes(i.key)
    )
    return route.fulfill({
      json: {
        data: Object.fromEntries(
          selected.map((i) => [
            i.key,
            { ...fixtureQuote(i.key), price: listings.indexOf(i) + 100 },
          ])
        ),
        instruments: selected,
        sessions: {
          NSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
          BSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
        },
      },
    })
  })
  await page.reload()
  await selectMarketOption(page, "Sort watchlist", "Price highest first")
  const buttons = page.locator(".watchlist-remove")
  await expect(buttons).toHaveCount(4)
  await expect(buttons.first()).toHaveAttribute(
    "aria-label",
    "Remove TEST0 NSE from watchlist"
  )
  for (const [index, keyboard] of [
    [1, false],
    [0, true],
    [1, true],
    [0, false],
  ] as const) {
    const count = await buttons.count()
    const target = buttons.nth(index)
    const neighbor =
      count > 1
        ? await buttons
            .nth(index + 1 < count ? index + 1 : index - 1)
            .getAttribute("aria-label")
        : null
    if (keyboard) {
      await target.focus()
      await page.keyboard.press("Enter")
    } else await target.click()
    await expect(buttons).toHaveCount(count - 1)
    await expect(search).not.toBeFocused()
    if (neighbor)
      await expect(
        page.getByRole("button", { name: neighbor, exact: true })
      ).toBeFocused()
    else
      await expect(
        page.getByRole("link", { name: "Explore stocks", exact: true })
      ).toBeFocused()
  }
  // The newest toast is at the front of the stack (first in DOM order).
  const undo = page.getByRole("button", { name: "Undo", exact: true }).first()
  await undo.focus()
  await page.keyboard.press("Enter")
  await expect(buttons).toHaveCount(1)
  await expect(buttons.first()).toBeFocused()
  await expect(search).not.toBeFocused()
})

test("watchlist pending updates do not steal focus from search", async ({
  page,
}) => {
  const account = emptyAccount()
  account.watchlist = [listing.key]
  await signIntoPortfolio(page, account)
  let release: (() => void) | undefined
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    await new Promise<void>((resolve) => {
      release = resolve
    })
    return route.fallback()
  })
  await page.goto("/watchlists")
  const search = page.getByLabel("Search and add stocks", { exact: true })
  await search.fill("CANBK")
  await page.keyboard.press("Escape")
  await page.locator(".watchlist-remove").click()
  await expect(
    page.getByRole("region", { name: "Search results", exact: true })
  ).toHaveCount(0)
  await expect.poll(() => !!release).toBe(true)
  await search.focus()
  await page.keyboard.press("Escape")
  release!()
  await expect(
    page.getByText("Removed from watchlist", { exact: true })
  ).toBeVisible()
  await expect(search).toBeFocused()
  await expect(
    page.getByRole("region", { name: "Search results", exact: true })
  ).toHaveCount(0)
  release = undefined
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect.poll(() => !!release).toBe(true)
  await search.focus()
  release!()
  await expect(
    page.getByText("Restored to watchlist", { exact: true })
  ).toBeVisible()
  await expect(search).toBeFocused()
})

test("watchlist search has one focus indicator and aligned contents", async ({
  page,
}, info) => {
  const account = emptyAccount()
  account.watchlist = [listing.key]
  await signIntoPortfolio(page, account)
  await page.goto("/watchlists")
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.reload()
    const input = page.getByLabel("Search and add stocks", { exact: true })
    const group = page.locator(".watchlist-controls [data-slot=input-group]")
    const icon = group.locator("svg")
    const sort = page.getByRole("combobox", {
      name: "Sort watchlist",
      exact: true,
    })
    await expect(input).not.toBeFocused()
    const unfocusedBox = (await group.boundingBox())!
    await input.focus()
    await expect(input).toHaveCSS("outline-style", "none")
    await expect(input).toHaveCSS("border-left-width", "0px")
    const shadow = await group.evaluate(
      (node) => getComputedStyle(node).boxShadow
    )
    expect(shadow).not.toBe("none")
    const box = (await group.boundingBox())!,
      inputBox = (await input.boundingBox())!,
      iconBox = (await icon.boundingBox())!,
      sortBox = (await sort.boundingBox())!
    expect(box).toEqual(unfocusedBox)
    expect(
      Math.abs(
        iconBox.y + iconBox.height / 2 - (inputBox.y + inputBox.height / 2)
      )
    ).toBeLessThanOrEqual(1)
    const textInset = await input.evaluate((node) =>
      parseFloat(getComputedStyle(node).paddingLeft)
    )
    expect(
      inputBox.x + textInset - (iconBox.x + iconBox.width)
    ).toBeGreaterThanOrEqual(4)
    expect(Math.abs(box.height - sortBox.height)).toBeLessThanOrEqual(2)
    if (info.project.name === "desktop")
      expect(Math.abs(box.y - sortBox.y)).toBeLessThanOrEqual(1)
    else expect(sortBox.y).toBeGreaterThan(box.y + box.height)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
    await page.screenshot({
      path: info.outputPath(`watchlist-search-${theme}.png`),
    })
  }
})

test("iteration 6 mutation failures, pending actions and idempotent Undo", async ({
  page,
}) => {
  const account = emptyAccount()
  account.watchlist = [listing.key]
  await signIntoPortfolio(page, account)
  let failing = true,
    writes = 0
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    writes++
    if (failing)
      return route.fulfill({
        status: 503,
        json: { error: { message: "Please retry the update." } },
      })
    const body = route.request().postDataJSON()
    // Simulate another client already restoring the listing; saved=true stays idempotent.
    account.watchlist = body.saved
      ? [...new Set([...account.watchlist, body.key])]
      : account.watchlist.filter((key) => key !== body.key)
    await new Promise((resolve) => setTimeout(resolve, 350))
    account.revision = (account.revision ?? 0) + 1
    return route.fulfill({ json: { ok: true, data: account } })
  })
  await page.goto("/watchlists")
  const remove = page.getByRole("button", {
    name: "Remove CANBK NSE from watchlist",
    exact: true,
  })
  await remove.click()
  await expect(
    page.getByText("Could not update watchlist", { exact: true })
  ).toBeVisible()
  await expect(remove).toBeEnabled()
  await expect(
    page.getByLabel("Search and add stocks", { exact: true })
  ).not.toBeFocused()
  expect(account.watchlist).toEqual([listing.key])
  failing = false
  await page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(remove).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "Undo", exact: true })
  ).toBeVisible()
  account.watchlist = [listing.key]
  const undo = page.getByRole("button", { name: "Undo", exact: true })
  failing = true
  await undo.click()
  await expect(
    page.getByText("Could not restore listing", { exact: true })
  ).toBeVisible()
  failing = false
  await page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(
    page.getByText("Restored to watchlist", { exact: true })
  ).toBeVisible()
  expect(account.watchlist).toEqual([listing.key])
  expect(writes).toBe(4)
})

test("iteration 6 Buy sheet reuses paper order safeguards and restores focus", async ({
  page,
}, info) => {
  const account = emptyAccount()
  account.watchlist = [listing.key]
  await signIntoPortfolio(page, account)
  await page.goto("/watchlists")
  const buy = page.getByRole("button", { name: "Buy CANBK NSE", exact: true })
  await buy.focus()
  await page.keyboard.press("Enter")
  const sheet = page.getByRole("dialog")
  await expect(sheet).toBeVisible()
  await expect(sheet).toHaveAttribute(
    "data-side",
    info.project.name === "mobile" ? "bottom" : "right"
  )
  await expect(
    sheet.getByRole("button", { name: "Buy", exact: true })
  ).toHaveAttribute("aria-pressed", "true")
  await sheet.getByLabel("Quantity", { exact: true }).fill("0")
  await expect(
    sheet.getByRole("button", { name: "Place buy order", exact: true })
  ).toBeDisabled()
  await sheet.getByLabel("Quantity", { exact: true }).fill("100000")
  await expect(
    sheet.getByText("Not enough virtual cash. Reduce the quantity.")
  ).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(buy).toBeFocused()
  await page.keyboard.press("Enter")
  await sheet.getByLabel("Quantity", { exact: true }).fill("2")
  await sheet
    .getByRole("button", { name: "Place buy order", exact: true })
    .click()
  await expect(sheet).toHaveCount(0)
  await expect.poll(() => account.holdings[0]?.quantity).toBe(2)
  await expect(buy).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(sheet).toHaveCSS("opacity", "1")
  await page.screenshot({
    path: `docs/ui-polish/iteration-8/regression/regression/watchlist/order-${info.project.name}.png`,
  })
})

test("iteration 6 search cancellation, empty results and retry", async ({
  page,
}) => {
  await signIntoPortfolio(page, emptyAccount())
  let failSearch = true
  const queries: string[] = []
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type") !== "search") return route.fallback()
    const q = p.get("q") ?? ""
    queries.push(q)
    if (q === "error" && failSearch)
      return route.fulfill({
        status: 503,
        json: { error: { message: "Search unavailable." } },
      })
    if (q === "slow") {
      await new Promise((resolve) => setTimeout(resolve, 600))
      return route
        .fulfill({ json: { data: [listing], total: 1, page: 1, pageSize: 20 } })
        .catch(() => {})
    }
    return route.fallback()
  })
  await page.goto("/watchlists")
  const input = page.getByLabel("Search and add stocks", { exact: true })
  await input.fill("slow")
  await expect.poll(() => queries.includes("slow")).toBe(true)
  await input.fill("no-match")
  await expect(
    page.getByText("No matching listings", { exact: true })
  ).toBeVisible()
  await expect(
    page
      .getByRole("region", { name: "Search results", exact: true })
      .getByRole("link")
  ).toHaveCount(0)
  await page.getByRole("button", { name: "Reset search", exact: true }).click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue("")
  await input.fill("error")
  await expect(
    page
      .getByRole("region", { name: "Search results", exact: true })
      .getByRole("alert")
  ).toContainText("Search unavailable.")
  failSearch = false
  await page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(
    page.getByText("No matching listings", { exact: true })
  ).toBeVisible()
  await input.fill("Research")
  await expect(page.getByText(/Page 1 of 2/)).toBeVisible()
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page.getByText(/Page 2 of 2/)).toBeVisible()
})

test("iteration 6 sorting, unavailable quotes, long names and zoom", async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const account = emptyAccount()
  account.watchlist = [listing.key, bseListing.key, listings[2].key]
  const longName = "A Very Long Company Name With Several Words (India) Ltd"
  await page.route("**/api/market*", async (route) => {
    const p = new URL(route.request().url()).searchParams
    if (p.get("type") && p.get("type") !== "quotes") return route.fallback()
    const selected = listings.filter((i) =>
      (p.get("keys") ?? "").split(",").includes(i.key)
    )
    return route.fulfill({
      json: {
        data: Object.fromEntries(
          selected.map((i) => [
            i.key,
            {
              ...fixtureQuote(i.key),
              price:
                i.key === listing.key
                  ? null
                  : i.key === bseListing.key
                    ? 0
                    : -5,
              changePct:
                i.key === listing.key
                  ? null
                  : i.key === bseListing.key
                    ? 0
                    : -2,
            },
          ])
        ),
        sessions: {
          NSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
          BSE: { status: "NORMAL_OPEN", asOf: new Date().toISOString() },
        },
        instruments: selected.map((i) =>
          i.key === listing.key ? { ...i, name: longName } : i
        ),
      },
    })
  })
  await signIntoPortfolio(page, account)
  await page.goto("/watchlists")
  const rows = page.locator(".watchlist-row")
  await expect(rows).toHaveCount(3)
  const long = page.getByRole("link", {
    name: `${displayName(longName)} CANBK NSE`,
    exact: true,
  })
  await expect(long).toHaveAttribute("title", displayName(longName))
  for (const row of await rows.all())
    expect((await row.boundingBox())!.height).toBe(64)
  await selectMarketOption(page, "Sort watchlist", "Price highest first")
  await expect(rows.first()).toContainText("CANBK BSE")
  await expect(rows.last()).toContainText("CANBK NSE")
  await expect(rows.first().locator(".watchlist-price")).toHaveText(
    "₹0.000.00%"
  )
  await expect(rows.first().locator(".watchlist-price .neutral")).toHaveCount(1)
  await expect(rows.last().locator(".watchlist-price")).toHaveText("——")
  await selectMarketOption(page, "Sort watchlist", "1D change highest first")
  await expect(rows.nth(1)).toContainText("GOLDBEES NSE")
  await expect(rows.nth(1).locator(".negative")).toContainText("-2.00%")
  expect(account.watchlist).toEqual([
    listing.key,
    bseListing.key,
    listings[2].key,
  ])
  const button = page.getByRole("button", {
    name: "Buy CANBK NSE",
    exact: true,
  })
  if (info.project.name === "mobile") {
    await expect(button).toHaveCSS("opacity", "1")
    const box = (await button.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  await button.focus()
  await page.keyboard.press("Enter")
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Place buy order", exact: true })
  ).toBeDisabled()
  await expect(
    page.getByText("Waiting for a current, verifiable quote.", { exact: true })
  ).toBeVisible()
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 640, height: 500 })
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.reload()
    await expect(page.locator(".watchlist-row")).toHaveCount(3)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
    await page.screenshot({
      path: `docs/ui-polish/iteration-8/regression/regression/watchlist/zoom-${theme}-${info.project.name}.png`,
      fullPage: true,
    })
  }
})

test("iteration 6 watchlist contrast", async ({ page }, info) => {
  const account = emptyAccount()
  account.watchlist = [listing.key]
  await signIntoPortfolio(page, account)
  const measurements = []
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.goto("/watchlists")
    await expect(
      page.getByRole("heading", { name: "Watchlist", exact: true })
    ).toBeVisible()
    await page.locator(".watchlist-row").first().hover()
    const values = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement)
      const probe = document.createElement("span")
      document.body.append(probe)
      function rgb(token: string) {
        probe.style.color = root.getPropertyValue(token)
        return getComputedStyle(probe)
          .color.match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
      }
      function luminance(rgb: number[]) {
        const c = rgb
          .map((v) => v / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
      }
      function ratio(a: number[], b: number[]) {
        const x = luminance(a),
          y = luminance(b)
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
      }
      const results = ["--text-muted", "--gain", "--loss", "--neutral"].flatMap(
        (token) =>
          ["--bg", "--surface"].map((background) => ({
            token,
            background,
            ratio: ratio(rgb(token), rgb(background)),
          }))
      )
      const row = document.querySelector(".watchlist-row")!
      const muted = row.querySelector(".text-muted-foreground")!
      const parseColor = (color: string) =>
        color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
      results.push({
        token: "rendered muted text",
        background: "row hover",
        ratio: ratio(
          parseColor(getComputedStyle(muted).color),
          parseColor(getComputedStyle(row).backgroundColor)
        ),
      })
      probe.remove()
      return results
    })
    for (const value of values) expect(value.ratio).toBeGreaterThanOrEqual(4.5)
    measurements.push({ theme, values })
  }
  const { writeFile } = await import("node:fs/promises")
  await writeFile(
    `docs/ui-polish/iteration-8/regression/regression/watchlist/contrast-${info.project.name}.json`,
    JSON.stringify(measurements, null, 2)
  )
})

test("iteration 7 screener responsive evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(180000)
  const phase = process.env.STOX_POLISH_PHASE ?? "after"
  await page.goto("/screener")
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto("/screener")
      await expect(page.locator("h1")).toBeVisible()
      await expect(page.getByRole("table")).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
      await page.screenshot({
        path: `docs/ui-polish/iteration-8/regression/${phase}-${theme}-${width}.png`,
        fullPage: true,
      })
    }
  }
})

test("iteration 7 screener contrast", async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/screener")
  const measurements = []
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.goto("/screener")
    await expect(
      page.getByRole("heading", { name: "Screener", exact: true })
    ).toBeVisible()
    await page.locator(".screener-table tbody tr").first().hover()
    const values = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement)
      const probe = document.createElement("span")
      document.body.append(probe)
      function rgb(token: string) {
        probe.style.color = root.getPropertyValue(token)
        return getComputedStyle(probe)
          .color.match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
      }
      function luminance(rgb: number[]) {
        const c = rgb
          .map((v) => v / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
      }
      function ratio(a: number[], b: number[]) {
        const x = luminance(a),
          y = luminance(b)
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
      }
      const results = ["--text-muted", "--gain", "--loss", "--neutral"].flatMap(
        (token) =>
          ["--bg", "--surface"].map((background) => ({
            token,
            background,
            ratio: ratio(rgb(token), rgb(background)),
          }))
      )
      const row = document.querySelector(".screener-table tbody tr")!
      const muted = row.querySelector(".text-muted-foreground")!
      const parseColor = (color: string) =>
        color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
      results.push({
        token: "rendered muted text",
        background: "row hover",
        ratio: ratio(
          parseColor(getComputedStyle(muted).color),
          parseColor(getComputedStyle(row).backgroundColor)
        ),
      })
      probe.remove()
      return results
    })
    for (const value of values)
      expect(
        value.ratio,
        `${theme}: ${value.token} against ${value.background}`
      ).toBeGreaterThanOrEqual(4.5)
    measurements.push({ theme, values })
  }
  const { writeFile } = await import("node:fs/promises")
  await writeFile(
    `docs/ui-polish/iteration-8/regression/contrast-${info.project.name}.json`,
    JSON.stringify(measurements, null, 2)
  )
})

test("iteration 7 presets, removable legacy filters and defaults", async ({
  page,
}) => {
  await page.goto("/screener?pageSize=&sort=&direction=&page=&universe=")
  await expect(page.getByRole("table")).toBeVisible()
  await expect(
    page.getByRole("combobox", { name: "Rows per page", exact: true })
  ).toHaveText("50")
  await page.goto("/screener?q=Bank")
  await expect(page.getByRole("table")).toBeVisible()
  await expect(
    page.getByRole("button", { name: "NSE", exact: true })
  ).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Remove Search filter" }).click()
  await expect(page).not.toHaveURL(/[?&]q=/)
  const value = page.getByRole("button", {
    name: "Value & profitability",
    exact: true,
  })
  await value.click()
  await expect(page).toHaveURL(/hasFinancialData=true/)
  await expect(value).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "BSE", exact: true }).click()
  await expect(value).toHaveAttribute("aria-pressed", "true")
  await value.click()
  await expect(page).not.toHaveURL(/peMax=/)
  await expect(page).toHaveURL(/exchange=BSE/)
  await page.getByRole("button", { name: "Clear all", exact: true }).click()
  await expect(page).toHaveURL(/exchange=NSE/)
  await expect(page).toHaveURL(/pageSize=50/)
  await expect(page).toHaveURL(/sort=volume/)
  await expect(
    page.getByRole("button", { name: "Clear all", exact: true })
  ).toHaveCount(0)
  for (const name of ["Gainers", "Losers", "High volume"]) {
    const preset = page.getByRole("button", { name, exact: true })
    await preset.click()
    await expect(preset).toHaveAttribute("aria-pressed", "true")
    await preset.click()
    await expect(preset).toHaveAttribute("aria-pressed", "false")
  }
})

test("iteration 7 numeric debounce, invalid ranges and history races", async ({
  page,
}, info) => {
  const requests: string[] = []
  page.on("request", (request) => {
    if (request.url().includes("type=screen")) requests.push(request.url())
  })
  await page.goto("/screener")
  await expect(page.getByRole("table")).toBeVisible()
  await page.getByRole("button", { name: "More filters", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toHaveAttribute(
    "data-side",
    info.project.name === "mobile" ? "bottom" : "right"
  )
  const min = dialog.getByLabel("Min price ₹", { exact: true })
  const max = dialog.getByLabel("Max price ₹", { exact: true })
  await page.clock.install()
  await page.clock.pauseAt(new Date())
  await min.fill("1")
  await min.fill("10")
  await min.fill("20")
  await page.clock.fastForward(301)
  await page.clock.resume()
  await expect(page).toHaveURL(/priceMin=20/)
  await expect(page.locator(".screener-table")).toBeVisible()
  expect(requests.some((url) => /priceMin=1(&|$)/.test(url))).toBe(false)
  await max.fill("10")
  await expect(max).toHaveAttribute("aria-invalid", "true")
  await page.waitForTimeout(400)
  expect(
    requests.some((url) => new URL(url).searchParams.get("priceMax") === "10")
  ).toBe(false)
  await max.fill("90")
  await expect(page).toHaveURL(/priceMax=90/)
  await min.fill("-")
  await expect(min).toHaveAttribute("aria-invalid", "true")
  await page.waitForTimeout(350)
  await expect(page).toHaveURL(/priceMin=20/)
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 10000))
  await min.fill("30")
  await dialog.getByRole("switch", { name: "Has financial data" }).click()
  await expect(page).toHaveURL(/priceMin=30/)
  await expect(page).toHaveURL(/hasFinancialData=true/)
  await min.fill("40")
  await page.goBack()
  await page.clock.resume()
  await expect(min).toHaveValue("20")
  await page.waitForTimeout(400)
  await expect(page).not.toHaveURL(/priceMin=40/)
  await page.goForward()
  await expect(min).toHaveValue("30")
  await page.keyboard.press("Escape")
  await expect(dialog).not.toBeVisible()
  await expect(
    page.getByRole("button", { name: "More filters", exact: true })
  ).toBeFocused()
  await page.reload()
  await page.getByRole("button", { name: "More filters", exact: true }).click()
  await expect(page.getByLabel("Min price ₹", { exact: true })).toHaveValue(
    "30"
  )
  await page.screenshot({
    path: `docs/ui-polish/iteration-8/regression/filters-${info.project.name}.png`,
    fullPage: true,
  })
})

test("iteration 7 sorting, columns and listing pagination", async ({
  page,
}) => {
  await page.goto("/screener")
  await expect(page.getByRole("table")).toBeVisible()
  const volume = page.getByRole("button", {
    name: "Sort by Volume",
    exact: true,
  })
  await volume.focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/direction=asc/)
  await expect(
    page.getByRole("columnheader").filter({ has: volume })
  ).toHaveAttribute("aria-sort", "ascending")
  await selectMarketOption(page, "Rows per page", "100")
  await expect(page.getByText("1–100 of 154", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page.getByText("101–154 of 154", { exact: true })).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Next", exact: true })
  ).toBeDisabled()
  await selectMarketOption(page, "Rows per page", "25")
  await expect(page).toHaveURL(/page=1(&|$)/)
  await expect(page.getByText("1–25 of 154", { exact: true })).toBeVisible()
  const input = page.getByRole("spinbutton", { name: "Page", exact: true })
  await input.fill("999")
  await input.press("Enter")
  await expect(input).toHaveAttribute("aria-invalid", "true")
  await input.fill("3")
  await input.press("Enter")
  await expect(page.getByText("51–75 of 154", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Columns", exact: true }).click()
  await page.getByRole("checkbox", { name: "P/B", exact: true }).uncheck()
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("button", { name: "Columns", exact: true })
  ).toBeFocused()
  await expect(
    page.getByRole("columnheader", { name: "Sort by P/B" })
  ).toHaveCount(0)
  await page.reload()
  await expect(
    page.getByRole("button", { name: "Sort by P/B", exact: true })
  ).toBeVisible()
})

test("iteration 7 Both grouping preserves exchange quotes, zero and missing ratios", async ({
  page,
}) => {
  await page.route("**/api/market?type=screen*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            ...listing,
            name: "A very long company name that must truncate within the company column",
            price: 0,
            changePct: 0,
            pe: null,
            pb: null,
            roe: null,
            roce: null,
            volume: 0,
          },
          {
            ...listing,
            key: "NSE_EQ|OTHER",
            isin: null,
            symbol: "OTHER",
            price: null,
            changePct: null,
            pe: null,
            pb: null,
            roe: null,
            roce: null,
            volume: null,
          },
          {
            ...bseListing,
            price: 99,
            changePct: -2,
            pe: null,
            pb: null,
            roe: null,
            roce: null,
            volume: 100,
          },
        ],
        total: 3,
        page: 1,
        pageSize: 50,
        coverage: fixtureCoverage,
      },
    })
  )
  await page.goto("/screener?exchange=both")
  const groups = page.locator(".screener-company-group")
  await expect(groups).toHaveCount(2)
  await expect(groups.first().locator("tr")).toHaveCount(2)
  await expect(groups.first()).toContainText("₹0.00")
  await expect(
    groups.first().locator("tr").first().locator("td").nth(7)
  ).toHaveText("0")
  await expect(groups.first()).toContainText("₹99.00")
  await expect(groups.nth(1)).toContainText("—")
  await expect(groups.first().getByRole("link").first()).toHaveAttribute(
    "title",
    /A very long company/i
  )
  const ratio = page.getByRole("button", { name: "Sort by P/E", exact: true })
  await ratio.focus()
  await expect(page.getByRole("tooltip")).toContainText(
    "Financial data is unavailable"
  )
  await page.keyboard.press("Escape")
  await expect(page.getByRole("tooltip")).not.toBeVisible()
  await page
    .getByRole("button", {
      name: `Add to watchlist: ${listing.symbol} NSE`,
      exact: true,
    })
    .click()
  await expect(page).toHaveURL(/screener/)
  await expect(
    page.getByText("Sign in to save your watchlist.", { exact: true })
  ).toBeVisible()
})

test("iteration 7 copy link success and failure", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          sessionStorage.setItem("copied", text)
        },
      },
    })
  )
  await page.goto("/screener?exchange=BSE")
  await page.getByRole("button", { name: "Copy view link" }).click()
  await expect(
    page.getByText("View link copied.", { exact: true })
  ).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toContain(
    "exchange=BSE"
  )
  await expect(
    page.getByRole("button", { name: "Copy view link" })
  ).toBeFocused()
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("Denied")
        },
      },
    })
  )
  await page.getByRole("button", { name: "Copy view link" }).click()
  await expect(
    page.getByText(
      "Copy the page URL from your address bar to share this view.",
      { exact: true }
    )
  ).toBeVisible()
})

test("iteration 7 geometry, sticky header and viewport-equivalent 200 percent reflow", async ({
  page,
}, info) => {
  await page.goto("/screener")
  const scroll = page.getByRole("region", { name: "Screener results table" })
  await expect(scroll).toBeVisible()
  const row = page.locator(".screener-table tbody tr").first()
  expect((await row.boundingBox())!.height).toBe(56)
  expect(
    (await page.locator(".screener-table th").first().boundingBox())!.width
  ).toBeGreaterThanOrEqual(260)
  await scroll.evaluate((node) => {
    node.scrollTop = 300
    node.scrollLeft = 150
  })
  const geometry = await scroll.evaluate((node) => ({
    top: node.getBoundingClientRect().top,
    header: node.querySelector("th")!.getBoundingClientRect().top,
  }))
  expect(Math.abs(geometry.top - geometry.header)).toBeLessThan(2)
  if (info.project.name === "mobile") {
    for (const target of [
      page.getByRole("button", { name: "Copy view link" }),
      page.getByRole("button", { name: "Gainers", exact: true }),
      page.getByRole("button", { name: "NSE", exact: true }),
      page.getByRole("button", { name: "Sort by Price", exact: true }),
      page.locator(".screener-bookmark button").first(),
    ]) {
      const box = (await target.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeGreaterThanOrEqual(44)
    }
  }
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.setViewportSize({ width: 640, height: 500 })
    await page.goto("/screener")
    await expect(page.getByRole("table")).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
    await page.screenshot({
      path: `docs/ui-polish/iteration-8/regression/zoom-${theme}-${info.project.name}.png`,
      fullPage: true,
    })
  }
})

test("iteration 7 loading, failure retry and obsolete response cancellation", async ({
  page,
}) => {
  let first = true
  await page.route("**/api/market?type=screen*", async (route) => {
    if (first) {
      first = false
      await new Promise((resolve) => setTimeout(resolve, 400))
      return route.fulfill({
        status: 503,
        json: { error: { message: "Fixture screen unavailable" } },
      })
    }
    if (new URL(route.request().url()).searchParams.get("exchange") === "BSE") {
      await new Promise((resolve) => setTimeout(resolve, 800))
      return route.fulfill({
        json: {
          data: [],
          total: 0,
          page: 1,
          pageSize: 50,
          coverage: fixtureCoverage,
        },
      })
    }
    return route.fallback()
  })
  await page.goto("/screener?page=0")
  await expect(
    page.getByRole("button", { name: "Reset view", exact: true })
  ).toBeVisible()
  expect(first).toBe(true)
  await page.getByRole("button", { name: "Reset view", exact: true }).click()
  await expect(
    page.getByRole("status", { name: "Loading screener results" })
  ).toBeVisible()
  await expect(
    page.getByText("Fixture screen unavailable", { exact: false })
  ).toBeVisible()
  await page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(page.getByRole("table")).toBeVisible()
  await page.getByRole("button", { name: "BSE", exact: true }).click()
  await expect(
    page.getByRole("status", { name: "Loading screener results" })
  ).toBeVisible()
  await page.getByRole("button", { name: "NSE", exact: true }).click()
  await expect(page.getByRole("table")).toBeVisible()
  await page.waitForTimeout(900)
  await expect(page.getByRole("table")).toBeVisible()
  await expect(
    page.getByRole("status").filter({ hasText: "154 results" })
  ).toBeVisible()
})

test("iteration 8 primary screen evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(600000)
  const phase = process.env.STOX_POLISH_PHASE ?? "after"
  const account = portfolioFixture()
  account.watchlist = [listing.key, bseListing.key]
  account.trades = [
    {
      id: "00000000-0000-4000-8000-000000000088",
      key: listing.key,
      side: "buy",
      quantity: 2,
      pricePaise: 10000,
      realisedPaise: 0,
      createdAt: "2026-10-20T09:00:00Z",
    },
  ]
  await signIntoPortfolio(page, account)
  const routes = [
    ["explore", "/"],
    ["stock", `/stocks/${encodeURIComponent(listing.key)}`],
    ["index", `/stocks/${encodeURIComponent(indices[0].key)}`],
    ["screener", "/screener"],
    ["watchlist", "/watchlists"],
    ["portfolio", "/portfolio"],
    ["orders", "/activity"],
    ["auth", "/auth"],
    ["settings", "/settings"],
    ["not-found", "/missing-ui-polish-page"],
  ]
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 1000 })
      for (const [name, route] of routes) {
        await page.goto(route)
        await expect(page.locator("h1")).toBeVisible()
        if (["stock", "index"].includes(name))
          await expect(
            page.getByRole("img", { name: /price chart/ })
          ).toBeVisible()
        if (["screener", "portfolio", "orders"].includes(name))
          await expect(page.getByRole("table")).toBeVisible()
        if (name === "watchlist")
          await expect(page.locator(".watchlist-row").first()).toBeVisible()
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth
        )
        if (phase !== "before")
          expect(overflow, `${name} ${theme} ${width}`).toBe(false)
        await page.screenshot({
          path: `docs/ui-polish/iteration-8/${phase}-${name}-${theme}-${width}.png`,
          fullPage: true,
        })
      }
    }
  }
})

test("iteration 8 account loading, independent failure, retry and retained data", async ({
  page,
}) => {
  await page.clock.install()
  const account = portfolioFixture()
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let mode = "loading"
  await mockAccount(page, account)
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback()
    if (mode === "loading") await held
    if (mode === "failure")
      return route.fulfill({
        status: 503,
        json: {
          error: {
            message: "Account connection failed. Retry the connection.",
          },
        },
      })
    return route.fallback()
  })
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("status", { name: "Loading holdings", exact: true })
  ).toBeVisible()
  await expect(
    page.getByText("Sign in to continue", { exact: true })
  ).toHaveCount(0)
  mode = "failure"
  release()
  const error = page
    .getByRole("alert")
    .filter({ hasText: "Account connection failed" })
  await expect(error).toBeVisible()
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange"))
  )
  await expect(error).toBeVisible()
  mode = "success"
  await error.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(
    page.getByLabel("Holdings summary", { exact: true })
  ).toBeVisible()
  await expect(error).toHaveCount(0)
  mode = "failure"
  await page.clock.fastForward(300001)
  await expect(error).toBeVisible()
  await expect(
    page.getByLabel("Holdings summary", { exact: true })
  ).toBeVisible()
})

test("iteration 8 an old account response cannot restore a signed-out owner", async ({
  page,
}) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await mockAccount(page, portfolioFixture())
  await page.route("**/api/account*", async (route) => {
    await held
    return route.fallback()
  })
  await page.route("**/auth/v1/logout*", (route) =>
    route.fulfill({ status: 204 })
  )
  await page.goto("/auth")
  await waitForAuthHydration(page)
  await page.getByLabel("Email address").fill("evaluator@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(
    page.getByRole("status", { name: "Loading holdings", exact: true })
  ).toBeVisible()
  await page.goto("/settings")
  await page.getByRole("button", { name: "Sign out", exact: true }).click()
  await expect(
    page.getByText("You’re signed out.", { exact: true })
  ).toBeVisible()
  release()
  await page.goto("/portfolio")
  await expect(
    page.getByText("Sign in to continue", { exact: true })
  ).toBeVisible()
  await expect(
    page.getByLabel("Holdings summary", { exact: true })
  ).toHaveCount(0)
})

test("iteration 8 chart data is keyboard accessible, paginated locally and refresh stable", async ({
  page,
}) => {
  await page.clock.install()
  let calls = 0
  const candles = Array.from({ length: 61 }, (_, n) => ({
    time: new Date(
      Date.parse("2026-10-20T03:45:00Z") + n * 60000
    ).toISOString(),
    open: 100,
    high: 200,
    low: 90,
    close: 100 + n,
    volume: n === 0 ? 0 : n === 1 ? null : n * 100,
  }))
  await page.route("**/api/market*", (route) => {
    if (new URL(route.request().url()).searchParams.get("type") !== "history")
      return route.fallback()
    calls++
    return route.fulfill({ json: { data: candles } })
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  const toggle = page.getByRole("button", {
    name: "View chart data",
    exact: true,
  })
  await expect(toggle).toBeVisible()
  await expect(
    page.getByRole("region", { name: "Chart data table", exact: true })
  ).toHaveCount(0)
  const before = calls
  await toggle.focus()
  await page.keyboard.press("Enter")
  const table = page.getByRole("region", {
    name: "Chart data table",
    exact: true,
  })
  await expect(table).toBeVisible()
  await expect(table.locator("tbody tr")).toHaveCount(25)
  await expect(
    table.locator("tbody tr").first().locator("td").last()
  ).toHaveText("0")
  await expect(
    table.locator("tbody tr").nth(1).locator("td").last()
  ).toHaveText("—")
  await page.getByRole("button", { name: "Next chart data page" }).focus()
  await page.keyboard.press("Enter")
  await expect(
    page.getByText("26–50 of 61 observations", { exact: true })
  ).toBeVisible()
  expect(calls).toBe(before)
  await page.clock.fastForward(60001)
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange"))
  )
  await expect.poll(() => calls).toBeGreaterThan(before)
  await expect(
    page.getByText("26–50 of 61 observations", { exact: true })
  ).toBeVisible()
  await toggle.focus()
  await page.keyboard.press("Enter")
  await expect(table).not.toBeVisible()
  await expect(toggle).toBeFocused()
  await page.getByTestId("chart-range-1W").click()
  await toggle.click()
  await expect(
    page.getByText("1–25 of 61 observations", { exact: true })
  ).toBeVisible()
  await signIntoPortfolio(page, portfolioFixture())
  await page
    .getByRole("button", { name: "View chart data", exact: true })
    .click()
  await expect(
    page
      .getByRole("region", { name: "Chart data table", exact: true })
      .locator("tbody tr")
  ).toHaveCount(2)
})

test("iteration 8 search links, empty recovery and Orders empty action", async ({
  page,
}) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Search stocks", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Search stocks and ETFs" })
  const input = dialog.getByRole("textbox", { name: "Search instruments" })
  await input.fill("zzzz-no-instrument")
  await dialog
    .getByRole("button", { name: "Reset search", exact: true })
    .click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue("")
  await input.fill(listing.symbol)
  await expect(dialog.getByRole("link").first()).toHaveAttribute(
    "href",
    /stocks/
  )
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("button", { name: "Search stocks", exact: true })
  ).toBeFocused()
  await signIntoPortfolio(page, emptyAccount())
  await page.goto("/activity")
  await expect(page.getByText("No open orders", { exact: true })).toBeVisible()
  await expect(
    page.getByRole("link", { name: "Explore stocks", exact: true })
  ).toHaveAttribute("href", "/")
})

test("iteration 8 contrast across screens and interactive states", async ({
  page,
}, info) => {
  test.setTimeout(240000)
  const { auditContrast } = await import("./contrast")
  const { writeFile } = await import("node:fs/promises")
  const account = portfolioFixture()
  account.watchlist = [listing.key]
  account.trades = [
    {
      id: "00000000-0000-4000-8000-000000000088",
      key: listing.key,
      side: "buy",
      quantity: 2,
      pricePaise: 10000,
      realisedPaise: 0,
      createdAt: "2026-10-20T09:00:00Z",
    },
  ]
  await signIntoPortfolio(page, account)
  await page.emulateMedia({ reducedMotion: "reduce" })
  const measurements = []
  const routes = [
    "/",
    `/stocks/${encodeURIComponent(listing.key)}`,
    `/stocks/${encodeURIComponent(indices[0].key)}`,
    "/screener",
    "/watchlists",
    "/portfolio",
    "/activity",
    "/auth",
    "/settings",
    "/missing-ui-polish-page",
  ]
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const route of routes) {
      await page.goto(route)
      await expect(page.locator("h1")).toBeVisible()
      if (route.startsWith("/stocks"))
        await expect(
          page.getByRole("img", { name: /price chart/ })
        ).toBeVisible()
      if (["/screener", "/portfolio", "/activity"].includes(route))
        await expect(page.getByRole("table")).toBeVisible()
      if (route === "/portfolio")
        await expect(
          page.getByRole("img", { name: /Recorded account value:/ })
        ).toBeVisible()
      const rest = await auditContrast(page)
      measurements.push({ theme, route, state: "rest/selected", ...rest })
      const control = page
        .locator(
          'button[data-variant="default"]:not([disabled]),button[data-variant="buy"]:not([disabled]),button[data-variant="sell"]:not([disabled])'
        )
        .first()
      if (await control.isVisible()) {
        await control.hover()
        await page.waitForTimeout(30)
        measurements.push({
          theme,
          route,
          state: "hover",
          ...(await auditContrast(page)),
        })
        await page.keyboard.press("Tab")
        await control.focus()
        const focus = await control.evaluate((el) => ({
          width: getComputedStyle(el).outlineWidth,
          style: getComputedStyle(el).outlineStyle,
        }))
        expect(parseFloat(focus.width)).toBeGreaterThanOrEqual(2)
        expect(focus.style).not.toBe("none")
        measurements.push({
          theme,
          route,
          state: "focus",
          ...(await auditContrast(page)),
        })
      }
    }
  }
  await writeFile(
    `docs/ui-polish/iteration-8/contrast-${info.project.name}.json`,
    JSON.stringify(measurements, null, 2)
  )
  const failures = measurements.flatMap((m) =>
    m.failures.map((f) => ({
      theme: m.theme,
      route: m.route,
      state: m.state,
      ...f,
    }))
  )
  expect(failures).toEqual([])
})

test("iteration 8 viewport-equivalent zoom, reduced motion and safe feedback", async ({
  page,
}, info) => {
  test.setTimeout(180000)
  const account = portfolioFixture()
  account.watchlist = [listing.key]
  await signIntoPortfolio(page, account)
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 640, height: 500 })
    for (const route of [
      "/",
      `/stocks/${encodeURIComponent(listing.key)}`,
      "/screener",
      "/watchlists",
      "/portfolio",
      "/activity",
      "/auth",
      "/settings",
    ]) {
      await page.goto(route)
      await expect(page.locator("h1")).toBeVisible()
      await expect(page.locator(".fade-in")).toHaveCSS("animation-name", "none")
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        ),
        route
      ).toBe(true)
      await page.screenshot({
        path: `docs/ui-polish/iteration-8/zoom-${theme}-${route === "/" ? "explore" : route.startsWith("/stocks") ? "stock" : route.slice(1)}-${info.project.name}.png`,
        fullPage: true,
      })
    }
  }
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto("/settings")
  const toggle = page.getByRole("button", { name: "dark", exact: true })
  await toggle.evaluate((el) =>
    window.scrollTo(0, scrollY + el.getBoundingClientRect().top - 160)
  )
  await toggle.focus()
  await page.keyboard.press("Space")
  await expect(
    page.getByText("Appearance updated.", { exact: true })
  ).toBeVisible()
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const focused = document.activeElement!.getBoundingClientRect()
        const toast = document
          .querySelector('[data-slot="toast"]')!
          .getBoundingClientRect()
        return !(
          focused.left < toast.right &&
          focused.right > toast.left &&
          focused.top < toast.bottom &&
          focused.bottom > toast.top
        )
      })
    )
    .toBe(true)
  await page.getByRole("button", { name: "Account menu", exact: true }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("button", { name: "Account menu", exact: true })
  ).toBeFocused()
})

test("iteration 8 global error is actionable and recoverable", async ({
  page,
}, info) => {
  let corrupt = true
  await page.route("**/api/market*", (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.get("type") === "instrument" && corrupt)
      return route.fulfill({
        json: {
          data: { ...listing, name: { broken: true } },
          fundamentals: company,
        },
      })
    return route.fallback()
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("heading", { name: /try that again/i })
  ).toBeVisible()
  await expect(
    page.getByText("Your saved account data is safe.", { exact: false })
  ).toHaveCount(0)
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.screenshot({
      path: `docs/ui-polish/iteration-8/error-${width}-${info.project.name}.png`,
      fullPage: true,
    })
  }
  corrupt = false
  await page.getByRole("button", { name: "Reload this view" }).click()
  await expect(page.getByRole("img", { name: /price chart/ })).toBeVisible()
})

test("iteration 8 keyboard-only research, save and paper-order journey", async ({
  page,
}) => {
  test.setTimeout(120000)
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.goto("/")
  const reach = async (target: ReturnType<Page["getByRole"]>) => {
    await expect(target).toBeVisible()
    for (let n = 0; n < 120; n++) {
      if (await target.evaluate((el) => el === document.activeElement)) return
      await page.keyboard.press("Tab")
    }
    throw new Error("Control is not reachable in the keyboard tab order")
  }
  await reach(page.getByRole("button", { name: "Search stocks", exact: true }))
  await page.keyboard.press("Enter")
  await expect(
    page.getByRole("textbox", { name: "Search instruments" })
  ).toBeFocused()
  await page.keyboard.type("CANBK")
  const result = page
    .getByRole("dialog")
    .getByRole("link", { name: /Canara Bank CANBK \(NSE\)/ })
  await reach(result)
  await page.keyboard.press("Enter")
  const save = page.getByRole("button", {
    name: "Add to watchlist",
    exact: true,
  })
  await reach(save)
  await page.keyboard.press("Enter")
  await expect(
    page.getByRole("button", { name: "Watching", exact: true })
  ).toHaveAttribute("aria-pressed", "true")
  const mobileBuy = page
    .locator(".stock-mobile-actions")
    .getByRole("button", { name: "Buy", exact: true })
  if (await mobileBuy.isVisible()) {
    await reach(mobileBuy)
    await page.keyboard.press("Enter")
  }
  const submit = page.getByRole("button", {
    name: "Place buy order",
    exact: true,
  })
  await reach(submit)
  await expect(submit).toBeEnabled()
  await page.keyboard.press("Enter")
  await expect(
    page.getByText("Paper buy filled at ₹100.00.", { exact: true })
  ).toBeVisible()
  expect(account.trades).toHaveLength(1)
  expect(account.watchlist).toContain(listing.key)
})

test("iteration 8 mobile hit areas and overlay focus semantics", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "mobile")
  test.setTimeout(180000)
  const account = portfolioFixture()
  account.watchlist = [listing.key]
  account.trades = [
    {
      id: "00000000-0000-4000-8000-000000000088",
      key: listing.key,
      side: "buy",
      quantity: 2,
      pricePaise: 10000,
      realisedPaise: 0,
      createdAt: "2026-10-20T09:00:00Z",
    },
  ]
  await signIntoPortfolio(page, account)
  const failures = []
  for (const route of [
    "/",
    `/stocks/${encodeURIComponent(listing.key)}`,
    "/screener",
    "/watchlists",
    "/portfolio",
    "/activity",
    "/auth",
    "/settings",
  ]) {
    await page.goto(route)
    await expect(page.locator("h1")).toBeVisible()
    if (route.startsWith("/stocks"))
      await expect(page.getByRole("img", { name: /price chart/ })).toBeVisible()
    if (["/screener", "/portfolio", "/activity"].includes(route))
      await expect(page.getByRole("table")).toBeVisible()
    const bad = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          'button,a[href],input,[role="combobox"],[role="checkbox"],[role="switch"]'
        ),
      ].flatMap((el) => {
        const rect = el.getBoundingClientRect(),
          style = getComputedStyle(el)
        if (
          !rect.width ||
          !rect.height ||
          style.display === "none" ||
          style.visibility === "hidden" ||
          el.closest(
            '.sr-only,[hidden],[disabled],[aria-disabled="true"],nextjs-portal'
          ) ||
          rect.bottom <= 0 ||
          rect.top >= innerHeight
        )
          return []
        const after = getComputedStyle(el, "::after")
        const width = Math.max(
          rect.width,
          after.content !== "none" ? parseFloat(after.width) || 0 : 0
        )
        const height = Math.max(
          rect.height,
          after.content !== "none" ? parseFloat(after.height) || 0 : 0
        )
        return width >= 43.9 && height >= 43.9
          ? []
          : [
              {
                text:
                  el.getAttribute("aria-label") ??
                  el.textContent?.trim().slice(0, 70),
                width,
                height,
                slot: el.dataset.slot,
              },
            ]
      })
    )
    failures.push(...bad.map((b) => ({ route, ...b })))
  }
  const { writeFile } = await import("node:fs/promises")
  await writeFile(
    "docs/ui-polish/iteration-8/touch-targets.json",
    JSON.stringify(failures, null, 2)
  )
  expect(failures).toEqual([])
})

test("iteration 8 transient and overlay evidence", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop")
  test.setTimeout(240000)
  const account = emptyAccount()
  let mode = "success"
  let release = () => {}
  let held = Promise.resolve()
  const { auditContrast } = await import("./contrast")
  const { writeFile } = await import("node:fs/promises")
  const contrast: unknown[] = []
  await signIntoPortfolio(page, account)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback()
    if (mode === "loading") await held
    if (mode === "failure")
      return route.fulfill({
        status: 503,
        json: {
          error: {
            message: "Account connection failed. Retry the connection.",
          },
        },
      })
    return route.fallback()
  })
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 1000 })
      const capture = async (name: string) => {
        const measured = await auditContrast(page)
        contrast.push({ name, theme, width, ...measured })
        expect(measured.failures, name).toEqual([])
        await page.screenshot({
          path: `docs/ui-polish/iteration-8/state-${name}-${theme}-${width}.png`,
          fullPage: true,
        })
      }
      mode = "loading"
      held = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.goto("/portfolio")
      await expect(
        page.getByRole("status", { name: "Loading holdings", exact: true })
      ).toBeVisible()
      await capture("account-loading")
      mode = "failure"
      release()
      const error = page
        .getByRole("alert")
        .filter({ hasText: "Account connection failed" })
      await expect(error).toBeVisible()
      await capture("account-error")
      mode = "success"
      await error.getByRole("button", { name: "Retry", exact: true }).click()
      await expect(error).toHaveCount(0)
      for (const [name, route] of [
        ["portfolio-empty", "/portfolio"],
        ["orders-empty", "/activity"],
        ["watchlist-empty", "/watchlists"],
      ]) {
        await page.goto(route)
        await expect(
          page.getByRole("link", { name: "Explore stocks", exact: true })
        ).toBeVisible()
        await capture(name)
      }
      const inlineSearch = page.getByLabel("Search and add stocks", {
        exact: true,
      })
      await inlineSearch.fill("no-matching-instrument")
      const resetSearch = page.getByRole("button", {
        name: "Reset search",
        exact: true,
      })
      await expect(resetSearch).toBeVisible()
      await capture("watchlist-search-empty")
      await resetSearch.click()
      await expect(inlineSearch).toBeFocused()
      await expect(inlineSearch).toHaveValue("")
      await page
        .getByRole("button", { name: "Search stocks", exact: true })
        .click()
      const dialog = page.getByRole("dialog", {
        name: "Search stocks and ETFs",
      })
      await dialog
        .getByRole("textbox", { name: "Search instruments" })
        .fill("no-matching-instrument")
      await expect(
        dialog.getByRole("button", { name: "Reset search", exact: true })
      ).toBeVisible()
      await capture("search-empty")
      await page.keyboard.press("Escape")
      await page.goto("/screener")
      await page
        .getByRole("button", { name: "More filters", exact: true })
        .click()
      await expect(
        page.getByRole("dialog", { name: "More filters", exact: true })
      ).toBeVisible()
      await capture("filters-sheet")
      await page.keyboard.press("Escape")
      await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
      await expect(
        page.getByRole("button", { name: "View chart data", exact: true })
      ).toBeVisible()
      await page
        .getByRole("button", { name: "View chart data", exact: true })
        .click()
      await capture("chart-data")
      await openOrder(page, "buy")
      await capture("order-form")
      await page.goto("/settings")
      const appearance = page.getByRole("button", {
        name: theme === "dark" ? "light" : "dark",
        exact: true,
      })
      await appearance.click()
      await expect(
        page.getByText("Appearance updated.", { exact: true })
      ).toBeVisible()
      await capture("success-toast")
      await page.evaluate(
        (value) => localStorage.setItem("theme", value),
        theme
      )
    }
  }
  await writeFile(
    "docs/ui-polish/iteration-8/contrast-overlays.json",
    JSON.stringify(contrast, null, 2)
  )
})

test("fast watchlist feedback precedes persistence and rolls back only the failed change", async ({
  page,
}) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  const save = page.getByRole("button", {
    name: "Add to watchlist",
    exact: true,
  })
  await expect(save).toBeVisible()
  let finish!: () => void
  const gate = new Promise<void>((resolve) => {
    finish = resolve
  })
  let reads = 0
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() !== "POST") {
      reads++
      return route.fallback()
    }
    await gate
    return route.fulfill({
      status: 503,
      json: { error: { message: "Could not save this listing." } },
    })
  })
  const feedback = await save.evaluate((button) => {
    const start = performance.now()
    ;(button as HTMLButtonElement).click()
    return new Promise<{ elapsed: number; saved: string | null }>((resolve) =>
      requestAnimationFrame(() =>
        resolve({
          elapsed: performance.now() - start,
          saved: button.getAttribute("aria-pressed"),
        })
      )
    )
  })
  expect(feedback.saved).toBe("true")
  expect(feedback.elapsed).toBeLessThan(100)
  expect(reads).toBe(0)
  expect(account.watchlist).toEqual([])
  finish()
  await expect(save).toBeVisible()
  await expect(
    page.getByText("Could not save this listing.", { exact: true })
  ).toBeVisible()
})

test("fast watchlist ignores an older account response after a confirmed save", async ({
  page,
}) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(
    page.getByRole("button", { name: "Add to watchlist", exact: true })
  ).toBeVisible()
  const stale = structuredClone(account)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let reading = false
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() === "POST") return route.fallback()
    reading = true
    await gate
    return route.fulfill({ json: { data: stale } })
  })
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect.poll(() => reading).toBe(true)
  await page
    .getByRole("button", { name: "Add to watchlist", exact: true })
    .click()
  await expect.poll(() => account.watchlist).toEqual([listing.key])
  release()
  await expect(
    page.getByRole("button", { name: "Watching", exact: true })
  ).toBeVisible()
})

for (const side of ["buy", "sell"] as const) {
  test(`persistent limit ${side} reserves resources, cancels, and releases them`, async ({
    page,
  }, info) => {
    const account = side === "sell" ? portfolioFixture() : emptyAccount()
    await signIntoPortfolio(page, account)
    await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
    await openOrder(page, side)
    await page
      .getByRole("group", { name: "Order price type", exact: true })
      .getByRole("button", { name: "Limit", exact: true })
      .click()
    const price = page.getByLabel("Limit price (₹)", { exact: true })
    await price.fill("10.001")
    await expect(
      page.getByRole("button", { name: `Place ${side} order`, exact: true })
    ).toBeDisabled()
    await price.fill(side === "buy" ? "90.00" : "110.00")
    await expect(price).toHaveValue(side === "buy" ? "90.00" : "110.00")
    await page
      .locator(
        info.project.name === "desktop"
          ? ".stock-order-rail"
          : ".stock-order-sheet"
      )
      .screenshot({
        caret: "initial",
        path: `test-results/limit-form-${side}-${info.project.name}.png`,
      })
    await expect(price).toHaveValue(side === "buy" ? "90.00" : "110.00")
    let reads = 0,
      marketRequests = 0
    await page.route("**/api/account*", async (route) => {
      if (route.request().method() === "GET") reads++
      return route.fallback()
    })
    await page.route("**/api/market*", async (route) => {
      marketRequests++
      return route.fallback()
    })
    await page
      .getByRole("button", { name: `Place ${side} order`, exact: true })
      .click()
    await expect(
      page.getByText("Limit order open until filled or cancelled.", {
        exact: true,
      })
    ).toBeVisible()
    expect(account.orders?.[0].status).toBe("open")
    expect(reads).toBe(0)
    expect(marketRequests).toBe(0)
    if (side === "buy") expect(account.reservedCashPaise).toBe(9000)
    else expect(account.holdings[0].reservedQuantity).toBe(1)
    await page.goto("/activity")
    await expect(
      page.getByRole("region", { name: "Open paper orders" })
    ).toContainText("Limit")
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1
      )
    ).toBe(true)
    await page.screenshot({
      path: `test-results/limit-${side}-${info.project.name}.png`,
      fullPage: true,
    })
    await page
      .getByRole("button", { name: new RegExp(`Actions for .* ${side} order`) })
      .click()
    await page
      .getByRole("menuitem", { name: "Cancel Order", exact: true })
      .click()
    await page
      .getByRole("button", { name: "Confirm cancel", exact: true })
      .click()
    await expect(
      page.getByText("Order cancelled. Reservation released.", { exact: true })
    ).toBeVisible()
    expect(account.orders?.[0].status).toBe("cancelled")
    expect(account.reservedCashPaise).toBe(0)
    expect(account.holdings[0]?.reservedQuantity ?? 0).toBe(0)
  })
}

test("market order retries retain their ID after an uncertain response", async ({
  page,
}) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await openOrder(page, "buy")
  const ids: string[] = []
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    ids.push(route.request().postDataJSON().id)
    if (ids.length === 1) return route.abort("failed")
    return route.fallback()
  })
  await page
    .getByRole("button", { name: "Place buy order", exact: true })
    .click()
  await expect(
    page.getByRole("alert").filter({ hasText: "Failed to fetch" })
  ).toBeVisible()
  await page
    .getByRole("button", { name: "Place buy order", exact: true })
    .click()
  await expect(
    page.getByText("Paper buy filled at ₹100.00.", { exact: true })
  ).toBeVisible()
  expect(ids).toHaveLength(2)
  expect(ids[0]).toBe(ids[1])
  expect(account.trades).toHaveLength(1)
})

test("fast watchlist discards a pending response after sign out", async ({
  page,
}) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await expect(
    page.getByRole("button", { name: "Add to watchlist", exact: true })
  ).toBeVisible()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    await gate
    return route.fulfill({
      json: {
        ok: true,
        data: { ...account, revision: 10, watchlist: [listing.key] },
      },
    })
  })
  await page.route("**/auth/v1/logout*", (route) => route.fulfill({ json: {} }))
  await page
    .getByRole("button", { name: "Add to watchlist", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Watching", exact: true })
  ).toBeVisible()
  await page.getByRole("button", { name: "Account menu", exact: true }).click()
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "Add to watchlist", exact: true })
  ).toBeVisible()
  release()
  await expect(
    page.getByText("Your account changed. Please retry.", { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Watching", exact: true })
  ).toHaveCount(0)
})

test("notification bell keeps placed and cancelled events once across reloads", async ({
  page,
}, info) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await openOrder(page, "buy")
  await page
    .getByRole("group", { name: "Order price type", exact: true })
    .getByRole("button", { name: "Limit", exact: true })
    .click()
  await page.getByLabel("Limit price (₹)", { exact: true }).fill("90.00")
  await page
    .getByRole("button", { name: "Place buy order", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Notifications, 1 unread", exact: true })
  ).toBeVisible()
  await page
    .getByRole("button", { name: "Notifications, 1 unread", exact: true })
    .click()
  await expect(
    page
      .getByRole("list", { name: "Order notifications" })
      .getByText("Order placed", { exact: true })
  ).toHaveCount(1)
  await expect(page.getByText("1 unread", { exact: true })).toBeVisible()
  await page.screenshot({
    path: info.outputPath(`notification-bell-${info.project.name}.png`),
  })
  await page
    .getByRole("link", { name: "View all notifications", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Notifications", exact: true })
  ).toBeVisible()
  await page
    .getByRole("list", { name: "Order notifications" })
    .getByRole("link")
    .first()
    .click()
  await expect(page).toHaveURL(/activity\/[0-9a-f-]{36}$/)
  await expect(
    page.getByRole("button", { name: "Notifications, 0 unread", exact: true })
  ).toBeVisible()
  await page.getByRole("button", { name: "Cancel Order", exact: true }).click()
  await page
    .getByRole("button", { name: "Confirm cancel", exact: true })
    .click()
  await expect(
    page.getByText("Cancelled", { exact: true }).first()
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Notifications, 1 unread", exact: true })
  ).toBeVisible()
  const joinsBeforeReload = notificationStats.get(page)!.joins
  await page.reload()
  await page
    .getByRole("button", { name: "Notifications, 1 unread", exact: true })
    .click()
  await expect(
    page
      .getByRole("list", { name: "Order notifications" })
      .getByText("Order cancelled", { exact: true })
  ).toHaveCount(1)
  await page.getByRole("button", { name: "Mark all read", exact: true }).click()
  await expect(page.getByText("0 unread", { exact: true })).toBeVisible()
  expect(notificationStats.get(page)!.joins).toBe(joinsBeforeReload + 1)
})

for (const side of ["buy", "sell"] as const) {
  test(`notification flow modifies ${side} quantity and price with safe reservations`, async ({
    page,
  }, info) => {
    const account = side === "sell" ? portfolioFixture() : emptyAccount()
    await signIntoPortfolio(page, account)
    await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
    await openOrder(page, side)
    await page
      .getByRole("group", { name: "Order price type", exact: true })
      .getByRole("button", { name: "Limit", exact: true })
      .click()
    await page
      .getByLabel("Limit price (₹)", { exact: true })
      .fill(side === "buy" ? "90.00" : "110.00")
    await page
      .getByRole("button", { name: `Place ${side} order`, exact: true })
      .click()
    await expect(
      page.getByText("Limit order open until filled or cancelled.", {
        exact: true,
      })
    ).toBeVisible()
    await navigateMain(page, "Orders")
    await expect.poll(() => notificationSockets.get(page)?.size).toBe(1)
    const joinsBeforeEdit = notificationStats.get(page)!.joins
    await page
      .getByRole("button", { name: new RegExp(`Actions for .* ${side} order`) })
      .click()
    await page
      .getByRole("menuitem", { name: "Modify Order", exact: true })
      .click()
    const dialog = page.locator("[data-order-panel]").filter({ visible: true })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel("Quantity", { exact: true }).fill("100000")
    await expect(
      dialog.getByRole("button", { name: "Save changes", exact: true })
    ).toBeDisabled()
    await dialog.getByLabel("Quantity", { exact: true }).fill("2")
    await dialog
      .getByLabel("Limit price (₹)", { exact: true })
      .fill(side === "buy" ? "80.00" : "120.00")
    await page.screenshot({
      path: info.outputPath(`modify-${side}-${info.project.name}.png`),
    })
    await dialog
      .getByRole("button", { name: "Save changes", exact: true })
      .click()
    await expect(dialog.getByLabel("Quantity", { exact: true })).toHaveCount(0)
    await expect(
      page.getByText("Limit order modified.", { exact: true })
    ).toBeVisible()
    expect(account.orders![0].quantity).toBe(2)
    expect(account.orders![0].limitPricePaise).toBe(
      side === "buy" ? 8000 : 12000
    )
    if (side === "buy") expect(account.reservedCashPaise).toBe(16000)
    else expect(account.holdings[0].reservedQuantity).toBe(2)
    await page
      .getByRole("button", { name: "Close order details", exact: true })
      .click()
    await page
      .getByRole("button", { name: /Notifications, \d+ unread/ })
      .click()
    const list = page.getByRole("list", { name: "Order notifications" })
    await expect(list.getByText("Order modified", { exact: true })).toHaveCount(
      1
    )
    await expect(list).toContainText("Previously 1 shares")
    expect(notificationStats.get(page)!.joins).toBe(joinsBeforeEdit)
  })
}

test("off-hours limit can be placed with no current quote while market stays disabled", async ({
  page,
}) => {
  const account = emptyAccount()
  await signIntoPortfolio(page, account)
  await page.route("**/api/market*", async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.has("type")) return route.fallback()
    return route.fulfill({
      json: {
        data: {},
        instruments: listings,
        sessions: {
          NSE: { status: "NORMAL_CLOSE", asOf: new Date().toISOString() },
          BSE: { status: "NORMAL_CLOSE", asOf: new Date().toISOString() },
        },
      },
    })
  })
  await page.goto(`/stocks/${encodeURIComponent(listing.key)}`)
  await openOrder(page, "buy")
  await expect(
    page.getByRole("button", { name: "Place buy order", exact: true })
  ).toBeDisabled()
  await page
    .getByRole("group", { name: "Order price type", exact: true })
    .getByRole("button", { name: "Limit", exact: true })
    .click()
  await page.getByLabel("Limit price (₹)", { exact: true }).fill("90.00")
  await expect(
    page.getByText(
      /Waiting for market session\. Your limit order can be placed now/
    )
  ).toBeVisible()
  await page
    .getByRole("button", { name: "Place buy order", exact: true })
    .click()
  await expect(
    page.getByText("Limit order open until filled or cancelled.", {
      exact: true,
    })
  ).toBeVisible()
  expect(account.orders![0].status).toBe("open")
  expect(account.trades).toHaveLength(0)
})

test("notification inbox paginates, filters unread, and loads history silently", async ({
  page,
}) => {
  await signIntoPortfolio(page, emptyAccount())
  const fixture = noticeFixtures.get(page)!
  for (let index = 0; index < 25; index++)
    fixture.add("cancelled", {
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      key: listing.key,
      side: "buy",
      quantity: 1,
      orderType: "limit",
      limitPricePaise: 9000,
      status: "cancelled",
      pricePaise: null,
      quoteAt: null,
      reason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
  await page.goto("/notifications")
  await expect(
    page.getByRole("list", { name: "Order notifications" }).getByRole("link")
  ).toHaveCount(20)
  await expect(
    page.getByText("Order cancelled. Reservation released.", { exact: true })
  ).toHaveCount(0)
  await page.getByRole("button", { name: "Load more", exact: true }).click()
  await expect(
    page.getByRole("list", { name: "Order notifications" }).getByRole("link")
  ).toHaveCount(25)
  await page.getByRole("button", { name: "Mark all read", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "Notifications, 0 unread", exact: true })
  ).toBeVisible()
  await page
    .getByRole("group", { name: "Notification filter", exact: true })
    .getByRole("button", { name: "Unread", exact: true })
    .click()
  await expect(
    page.getByText("No notifications yet", { exact: true })
  ).toBeVisible()
})

test("notifications recover missed events when realtime disconnects", async ({
  page,
}) => {
  await signIntoPortfolio(page, emptyAccount())
  await expect.poll(() => notificationSockets.get(page)?.size).toBe(1)
  for (const socket of notificationSockets.get(page)!.keys())
    socket.close({ code: 1011, reason: "Fixture outage" })
  await expect.poll(() => notificationSockets.get(page)?.size).toBe(0)
  const now = new Date().toISOString()
  noticeFixtures.get(page)!.add("cancelled", {
    id: "00000000-0000-4000-8000-000000000201",
    key: listing.key,
    side: "buy",
    quantity: 1,
    orderType: "limit",
    limitPricePaise: 9000,
    status: "cancelled",
    pricePaise: null,
    quoteAt: null,
    reason: null,
    createdAt: now,
    updatedAt: now,
  })
  await expect(
    page.getByRole("button", { name: "Notifications, 1 unread", exact: true })
  ).toBeVisible()
  await page
    .getByRole("button", { name: "Notifications, 1 unread", exact: true })
    .click()
  await expect(
    page
      .getByRole("list", { name: "Order notifications" })
      .getByText("Order cancelled", { exact: true })
  ).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("button", { name: "Notifications, 1 unread", exact: true })
  ).toBeFocused()
})

test("mark all read preserves a notification arriving during the request", async ({
  page,
}) => {
  await signIntoPortfolio(page, emptyAccount())
  await expect.poll(() => notificationSockets.get(page)?.size).toBe(1)
  const fixture = noticeFixtures.get(page)!,
    now = new Date().toISOString()
  const order: PaperOrder = {
    id: "00000000-0000-4000-8000-000000000202",
    key: listing.key,
    side: "buy",
    quantity: 1,
    orderType: "limit",
    limitPricePaise: 9000,
    status: "open",
    pricePaise: null,
    quoteAt: null,
    reason: null,
    createdAt: now,
    updatedAt: now,
  }
  fixture.add("placed", order)
  await page
    .getByRole("button", { name: "Notifications, 1 unread", exact: true })
    .click()
  let finish!: () => void
  const delay = new Promise<void>((resolve) => {
    finish = resolve
  })
  let received = false
  await page.route("**/api/notifications", async (route) => {
    if (
      route.request().method() === "POST" &&
      route.request().postDataJSON().action === "readAll"
    ) {
      received = true
      await delay
    }
    await route.fallback()
  })
  await page.getByRole("button", { name: "Mark all read", exact: true }).click()
  await expect.poll(() => received).toBe(true)
  fixture.add("cancelled", { ...order, status: "cancelled" })
  finish()
  await expect(page.getByText("1 unread", { exact: true })).toBeVisible()
  await expect(
    page
      .getByRole("list", { name: "Order notifications" })
      .getByText("Unread", { exact: true })
  ).toHaveCount(1)
  expect(
    fixture.events.find((event) => event.kind === "cancelled")!.readAt
  ).toBeNull()
})

test("notification responses from the previous account are discarded after sign out", async ({
  page,
}) => {
  await signIntoPortfolio(page, emptyAccount())
  await expect.poll(() => notificationSockets.get(page)?.size).toBe(1)
  await expect(
    page.getByRole("button", { name: "Notifications, 0 unread", exact: true })
  ).toBeVisible()
  let release!: () => void,
    received = false,
    finished = false
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/notifications*", async (route) => {
    received = true
    await gate
    await route.fulfill({
      json: { data: [], unreadCount: 42, throughId: "42", nextCursor: null },
    })
    finished = true
  })
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect.poll(() => received).toBe(true)
  await page.route("**/auth/v1/logout*", (route) => route.fulfill({ json: {} }))
  await page.getByRole("button", { name: "Account menu", exact: true }).click()
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click()
  await expect(page.getByText("Signed out.", { exact: true })).toBeVisible()
  release()
  await expect.poll(() => finished).toBe(true)
  await expect.poll(() => notificationSockets.get(page)?.size).toBe(0)
  await page
    .getByRole("button", { name: "Notifications, 0 unread", exact: true })
    .click()
  await expect(
    page.getByText("Sign in to view order notifications.", { exact: true })
  ).toBeVisible()
})

test("notification inbox retries a failed history request", async ({
  page,
}) => {
  await signIntoPortfolio(page, emptyAccount())
  let fail = true
  await page.route("**/api/notifications*", async (route) => {
    if (
      new URL(route.request().url()).searchParams.get("limit") === "20" &&
      fail
    ) {
      return route.fulfill({
        status: 503,
        json: { error: { message: "Inbox temporarily unavailable." } },
      })
    }
    return route.fallback()
  })
  await page.goto("/notifications")
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Inbox temporarily unavailable." })
  ).toBeVisible()
  fail = false
  await page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(
    page.getByText("Inbox temporarily unavailable.", { exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByText("No notifications yet", { exact: true })
  ).toBeVisible()
})

test("Explore restores saved rows and charts with all ranking and history requests held", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    const check = () => {
      const rows = document.querySelectorAll(".explore-movers tbody tr")
      if (
        rows.length === 6 &&
        !performance.getEntriesByName("stox:rows").length
      )
        performance.mark("stox:rows")
      if (document.querySelectorAll(".explore-sparkline svg").length === 6)
        performance.mark("stox:charts")
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  })
  const timings = () =>
    page.evaluate(() => ({
      rowsMs: performance.getEntriesByName("stox:rows")[0]?.startTime,
      chartsMs: performance.getEntriesByName("stox:charts")[0]?.startTime,
    }))
  await page.goto("/?sort=losers&universe=nifty50")
  const movers = page.getByRole("region", {
    name: "Top movers today",
    exact: true,
  })
  await expect(movers.locator("tbody tr")).toHaveCount(6)
  await movers.locator(".explore-movers").scrollIntoViewIfNeeded()
  await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
  await expect.poll(async () => (await timings()).chartsMs).toBeDefined()
  const cold = await timings()
  const originalRows = await movers.locator("tbody").innerText()
  const originalGeneration = await page
    .locator(".explore-page")
    .getAttribute("data-ranking-generation")
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<IDBValidKey[]>((resolve) => {
            const open = indexedDB.open("stox-public-market-v1")
            open.onsuccess = () => {
              const db = open.result
              const read = db
                .transaction("entries")
                .objectStore("entries")
                .getAllKeys()
              read.onsuccess = () => {
                resolve(read.result)
                db.close()
              }
            }
          })
      )
    )
    .toEqual(
      expect.arrayContaining([
        "rankings:v1:nifty50:losers",
        ...listings
          .filter((i) => i.kind !== "index")
          .slice(0, 6)
          .map((i) => `history:v6:${i.key}:1D:candles:5`),
      ])
    )
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const pending: string[] = []
  await page.route("**/api/market*", async (route) => {
    const type = new URL(route.request().url()).searchParams.get("type")
    if (!["rankings", "ranking-status", "history"].includes(type ?? ""))
      return route.fallback()
    pending.push(type!)
    await held
    return route.fulfill({
      status: 503,
      json: { error: { message: "Refresh unavailable" } },
    })
  })
  try {
    await page.reload()
    await expect(movers.locator("tbody tr")).toHaveCount(6)
    await movers.locator(".explore-movers").scrollIntoViewIfNeeded()
    await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
    await expect(movers.locator("tbody")).toHaveText(originalRows, {
      useInnerText: true,
    })
    await expect(page.locator(".explore-page")).toHaveAttribute(
      "data-ranking-generation",
      originalGeneration!
    )
    await expect(movers.getByRole("status", { name: /Loading/ })).toHaveCount(0)
    await expect(
      movers.getByText(/Cached ·|Not collected yet|Intraday charts update/)
    ).toHaveCount(0)
    expect(pending).toContain("rankings")
    expect(pending).toContain("ranking-status")
    await expect.poll(async () => (await timings()).chartsMs).toBeDefined()
    const measured = {
      cold,
      cachedReload: await timings(),
      note: "Local fixtures; DOM insertion sampled with requestAnimationFrame, not verified paint. Cached reload has all ranking/history requests held.",
    }
    console.log(
      `${info.project.name}: Explore cache timings ${JSON.stringify(measured)}`
    )
    await info.attach("cache-render-timings.json", {
      body: Buffer.from(JSON.stringify(measured)),
      contentType: "application/json",
    })
    await movers.screenshot({
      path: info.outputPath("restored-ranking-charts.png"),
    })
  } finally {
    release()
  }
  await expect(movers.getByText("Refresh unavailable")).toBeVisible()
  await expect(movers.locator(".explore-sparkline svg")).toHaveCount(6)
})

test("Explore returns to saved selections without skeletons or another rankings fetch", async ({
  page,
}) => {
  let requests = 0
  await page.route("**/api/market?type=rankings&*", (route) => {
    requests++
    return route.fulfill({ json: rankingFixtureBundle() })
  })
  await page.goto("/?sort=gainers&universe=nifty50")
  const movers = page.getByRole("region", {
    name: "Top movers today",
    exact: true,
  })
  await expect(movers.locator("tbody tr")).toHaveCount(6)
  await movers.getByRole("button", { name: "Losers", exact: true }).click()
  await expect(page).toHaveURL(/sort=losers/)
  await expect(movers.locator("tbody tr")).toHaveCount(6)
  const before = requests
  await movers.getByRole("button", { name: "Gainers", exact: true }).click()
  await expect(page).toHaveURL(/sort=gainers/)
  await expect(movers.locator("tbody tr")).toHaveCount(6)
  await expect(
    movers.getByRole("status", { name: /Loading discovery/ })
  ).toHaveCount(0)
  expect(requests).toBe(before)
})

test("Orders workspace filters, pagination, details, and URL restoration", async ({
  page,
}, info) => {
  const account = emptyAccount()
  account.orders = Array.from({ length: 55 }, (_, index): PaperOrder => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    key: listing.key,
    side: index % 2 ? "sell" : "buy",
    orderType: "limit",
    quantity: index + 1,
    limitPricePaise: 9000,
    status: index === 0 ? "open" : "filled",
    pricePaise: index === 0 ? null : 8900,
    createdAt: "2026-10-27T04:00:00Z",
    updatedAt: "2026-10-27T05:00:00Z",
    quoteAt: null,
    reason: null,
    orderVersion: 0,
  }))
  await signIntoPortfolio(page, account)
  await page.goto("/activity")
  await expect(
    page.getByRole("heading", { name: "Open Orders (1)", exact: true })
  ).toBeVisible()
  await page.getByRole("link", { name: "All Orders", exact: true }).click()
  await expect(page).toHaveURL(/activity\/all/)
  await expect(page.locator("main tbody tr")).toHaveCount(50)
  await page
    .getByRole("button", { name: "Load more orders", exact: true })
    .click()
  await expect(page.locator("main tbody tr")).toHaveCount(55)
  await page.locator("main tbody tr").last().getByRole("link").click()
  await expect(
    page.getByRole("heading", { name: "Order Details", exact: true })
  ).toBeVisible()
  await page.getByRole("link", { name: "Back to orders", exact: true }).click()
  await expect(page.locator("main tbody tr")).toHaveCount(55)
  await expect(
    page.locator("main tbody tr").last().getByRole("link")
  ).toBeFocused()
  await page.getByRole("button", { name: "Filters", exact: true }).click()
  const filters = page.getByRole("dialog", { name: "Filters", exact: true })
  await filters.getByRole("tab", { name: "Status", exact: true }).click()
  await filters.getByRole("checkbox", { name: "Open", exact: true }).check()
  await filters.getByRole("button", { name: "Apply", exact: true }).click()
  await expect(page).toHaveURL(/status=open/)
  await expect(page.locator("main tbody tr")).toHaveCount(1)
  await page.reload()
  await expect(page.locator("main tbody tr")).toHaveCount(1)
  await page.locator("main tbody tr").getByRole("link").click()
  await expect(
    page.getByRole("heading", { name: "Order Details", exact: true })
  ).toBeVisible()
  await expect(page).toHaveURL(/activity\/[0-9a-f-]{36}$/)
  await page.getByRole("link", { name: "Back to orders", exact: true }).click()
  await expect(page).toHaveURL(/activity\/all/)
  await expect(page.locator("main tbody tr").getByRole("link")).toBeFocused()
  await page
    .getByRole("button", { name: "Filters", exact: false })
    .first()
    .click()
  await filters.getByRole("tab", { name: "Date", exact: true }).click()
  await filters.getByRole("button", { name: "From date", exact: true }).click()
  await expect(page.locator('[data-slot="calendar"]')).toBeVisible()
  await page.screenshot({ path: info.outputPath("orders-date-filter.png") })
})

test("Orders workspace bulk cancellation keeps failed orders available for retry", async ({
  page,
}) => {
  const account = emptyAccount()
  account.orders = [1, 2].map((index): PaperOrder => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    key: listing.key,
    side: "buy",
    orderType: "limit",
    quantity: index,
    limitPricePaise: 9000,
    status: "open",
    pricePaise: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    quoteAt: null,
    reason: null,
  }))
  await signIntoPortfolio(page, account)
  let failed = false
  await page.route("**/api/account*", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON()
      if (
        body.action === "cancel" &&
        body.id === account.orders![1].id &&
        !failed
      ) {
        failed = true
        return route.fulfill({
          status: 409,
          json: { error: { message: "Cancellation failed. Retry." } },
        })
      }
    }
    return route.fallback()
  })
  await page.goto("/activity")
  await page
    .getByRole("checkbox", { name: "Select all open orders", exact: true })
    .check()
  await page
    .getByRole("button", { name: "Cancel selected (2)", exact: true })
    .click()
  const confirmation = page.getByRole("dialog", {
    name: "Cancel selected orders",
    exact: true,
  })
  await confirmation
    .getByRole("button", { name: "Confirm cancel (2)", exact: true })
    .click()
  await expect(confirmation).toContainText(
    "Failed — Cancellation failed. Retry."
  )
  await confirmation
    .getByRole("button", { name: "Retry remaining cancellations", exact: true })
    .click()
  await expect
    .poll(() => account.orders!.every((order) => order.status === "cancelled"))
    .toBe(true)
  await page.keyboard.press("Escape")
  await expect(page.getByText("No open orders", { exact: true })).toBeVisible()
})

test("Orders workspace market confirmation preserves the order on failure and retries safely", async ({
  page,
}) => {
  const account = emptyAccount()
  const id = "00000000-0000-4000-8000-000000000001"
  account.orders = [
    {
      id,
      key: listing.key,
      side: "buy",
      orderType: "limit",
      quantity: 2,
      limitPricePaise: 9000,
      status: "open",
      pricePaise: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      quoteAt: null,
      reason: null,
      orderVersion: 0,
    },
  ]
  await signIntoPortfolio(page, account)
  const requests: string[] = []
  await page.route("**/api/account*", async (route) => {
    if (
      route.request().method() === "POST" &&
      route.request().postDataJSON().action === "convertToMarket"
    ) {
      requests.push(route.request().postDataJSON().requestId)
      if (requests.length === 1)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              message:
                "Exchange session closed. Your limit order remains open.",
            },
          },
        })
    }
    return route.fallback()
  })
  await page.goto(`/activity/${id}`)
  const panel = page.locator("[data-order-panel]").filter({ visible: true })
  await page.getByRole("button", { name: "Buy at Market", exact: true }).click()
  await panel
    .getByRole("button", { name: "Confirm buy at market", exact: true })
    .click()
  await expect(
    panel.getByRole("alert").filter({ hasText: "Exchange session closed" })
  ).toBeVisible()
  expect(account.orders[0].status).toBe("open")
  await panel
    .getByRole("button", { name: "Confirm buy at market", exact: true })
    .click()
  await expect(
    page.getByText("Successful", { exact: true }).first()
  ).toBeVisible()
  expect(requests[0]).toBe(requests[1])
  expect(account.orders[0]).toMatchObject({
    id,
    status: "filled",
    orderType: "market",
  })
  expect(account.trades).toHaveLength(1)
})

test("Orders workspace responsive dark and light visual evidence", async ({
  page,
}, info) => {
  test.setTimeout(180000)
  const { auditContrast } = await import("./contrast")
  const account = emptyAccount()
  account.orders = Array.from({ length: 5 }, (_, index): PaperOrder => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    key: listings[index % listings.length].key,
    side: index % 2 ? "sell" : "buy",
    orderType: "limit",
    quantity: index + 1,
    limitPricePaise: 9000,
    status: index < 2 ? "open" : "filled",
    pricePaise: index < 2 ? null : 8900,
    createdAt: `2026-10-${27 - index}T04:00:00Z`,
    updatedAt: `2026-10-${27 - index}T05:00:00Z`,
    quoteAt: null,
    reason: null,
  }))
  await signIntoPortfolio(page, account)
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 960 })
      await page.goto("/activity")
      await expect(
        page.getByRole("heading", { name: "Open Orders (2)", exact: true })
      ).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        )
      ).toBe(true)
      await page.screenshot({
        path: info.outputPath(`orders-open-${theme}-${width}.png`),
        fullPage: true,
      })
      expect((await auditContrast(page)).failures).toEqual([])
      await page.goto("/activity/all")
      await expect(page.locator("main tbody tr")).toHaveCount(5)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        )
      ).toBe(true)
      await page.screenshot({
        path: info.outputPath(`orders-history-${theme}-${width}.png`),
        fullPage: true,
      })
      expect((await auditContrast(page)).failures).toEqual([])
      await page.goto(`/activity/${account.orders![0].id}`)
      await expect(
        page.getByRole("heading", { name: "Order Details", exact: true })
      ).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        )
      ).toBe(true)
      await page.screenshot({
        path: info.outputPath(`orders-details-${theme}-${width}.png`),
        fullPage: true,
      })
      expect((await auditContrast(page)).failures).toEqual([])
    }
  }
})

test("Orders routes align date groups and isolate row navigation from selection and actions", async ({
  page,
}, info) => {
  const account = emptyAccount()
  account.orders = Array.from({ length: 6 }, (_, index): PaperOrder => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    key: listings[index].key,
    side: index % 2 ? "sell" : "buy",
    orderType: index % 2 ? "market" : "limit",
    quantity: index ? 10000 + index : 1,
    limitPricePaise: index % 2 ? null : 9000,
    status: index < 2 ? "open" : index === 3 ? "cancelled" : "filled",
    pricePaise: index < 2 || index === 3 ? null : 123456789,
    createdAt: `2026-10-${27 - Math.floor(index / 2)}T04:00:00Z`,
    updatedAt: `2026-10-${27 - Math.floor(index / 2)}T05:00:00Z`,
    quoteAt: null,
    reason: null,
  }))
  // Persisted open orders are limits; market execution is immediate.
  account.orders[1].orderType = "limit"
  account.orders[1].limitPricePaise = 12000
  await signIntoPortfolio(page, account)
  await page.goto("/activity/all")
  await expect(page.locator("main table")).toHaveCount(3)
  const offsets = await page
    .locator("main table")
    .evaluateAll((tables) =>
      tables.map((table) =>
        [...table.querySelectorAll("thead th")].map(
          (cell) =>
            cell.getBoundingClientRect().left -
            table.getBoundingClientRect().left
        )
      )
    )
  expect(offsets).toHaveLength(3)
  for (const widths of offsets.slice(1))
    widths.forEach((left, index) =>
      expect(Math.abs(left - offsets[0][index])).toBeLessThan(1)
    )
  const search = page.getByRole("textbox", {
    name: "Search orders by company",
    exact: true,
  })
  await search.focus()
  const searchStyle = await search.evaluate((input) => ({
    outline: getComputedStyle(input).outlineStyle,
    inputHeight: input.getBoundingClientRect().height,
    groupHeight: input.parentElement!.getBoundingClientRect().height,
  }))
  expect(searchStyle.outline).toBe("none")
  expect(
    Math.abs(searchStyle.inputHeight - searchStyle.groupHeight)
  ).toBeLessThanOrEqual(2)
  const company = page.locator("main tbody a").first()
  expect(await company.evaluate((link) => getComputedStyle(link).color)).toBe(
    await company.evaluate(
      (link) => getComputedStyle(link.closest("td")!).color
    )
  )
  await page.locator("main tbody tr").first().locator("td").nth(3).click()
  await expect(page).toHaveURL(new RegExp(`/activity/${account.orders[0].id}$`))
  await expect(
    page.getByRole("link", { name: "Back to orders", exact: true })
  ).toHaveAttribute("href", "/activity/all")
  await page.reload()
  await expect(
    page.getByRole("heading", { name: "Order Details", exact: true })
  ).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/activity\/all$/)
  await expect(page.locator("main tbody tr")).toHaveCount(6)
  await page.goto("/activity")
  await expect(
    page.getByRole("button", { name: "Cancel order", exact: true })
  ).toHaveCount(0)
  await page.getByRole("checkbox", { name: /^Select .* buy order$/ }).check()
  await expect(page).toHaveURL(/activity$/)
  await expect(
    page.getByRole("button", { name: "Cancel order", exact: true })
  ).toBeVisible()
  await expect(
    page.locator('main tbody tr[data-state="selected"]')
  ).toHaveCount(1)
  await page
    .getByRole("checkbox", { name: "Select all open orders", exact: true })
    .check()
  await expect(
    page.getByRole("button", { name: "Cancel selected (2)", exact: true })
  ).toBeVisible()
  const trigger = page.getByRole("button", { name: /Actions for .* buy order/ })
  if (info.project.name === "desktop") await trigger.hover()
  else await trigger.click()
  await expect(
    page.getByRole("menuitem", { name: "Modify Order", exact: true })
  ).toBeVisible()
  await page
    .getByRole("menuitem", { name: "Modify Order", exact: true })
    .click()
  await expect(page).toHaveURL(/activity$/)
  await expect(page.getByLabel("Quantity", { exact: true })).toBeVisible()
  await page
    .getByRole("button", { name: "Close order details", exact: true })
    .click()
  await page.locator("main tbody tr").first().locator("td").nth(3).click()
  await expect(page).toHaveURL(new RegExp(`/activity/${account.orders[0].id}$`))
  await page.goto(`/activity?view=all&order=${account.orders[3].id}`)
  await expect(page).toHaveURL(new RegExp(`/activity/${account.orders[3].id}$`))
  await expect(
    page.getByRole("button", { name: "Modify Order", exact: true })
  ).toHaveCount(0)
  await expect(page.getByText("Order cancelled", { exact: true })).toBeVisible()
  await page.goto("/activity?view=all&status=filled")
  await expect(page).toHaveURL(/activity\/all\?status=filled$/)
  await page.goto("/activity/00000000-0000-4000-8000-000000000999")
  await expect(
    page.getByText("Order unavailable", { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: "View all orders", exact: true })
  ).toBeVisible()
  expect((await page.request.get("/activity/not-an-order-id")).status()).toBe(
    404
  )
})

test("Explore settles to an empty state when no ranking generation is published", async ({
  page,
}) => {
  const status = { ...rankingFixtureStatus(), generationId: null }
  await page.route("**/api/market?type=ranking-status", (route) =>
    route.fulfill({ json: status })
  )
  await page.route("**/api/market?type=rankings&*", (route) =>
    route.fulfill({ json: { status, active: null, movers: null, etfs: null } })
  )
  await page.goto("/")
  const movers = page.getByRole("region", {
    name: "Top movers today",
    exact: true,
  })
  await expect(
    movers.getByText("No published market refresh is available yet.")
  ).toBeVisible()
  await expect(
    movers.getByRole("status", { name: "Loading discovery section" })
  ).toHaveCount(0)
})
