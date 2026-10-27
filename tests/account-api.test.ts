import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { listing, indices, fixtureQuote, emptyAccount } from "./fixtures"

const fixtures = vi.hoisted(() => ({
  rpc: vi.fn(),
  existing: null as unknown,
  quotes: vi.fn(),
  after: [] as Array<() => Promise<void>>,
}))
vi.mock("next/server", () => ({
  after: (callback: () => Promise<void>) => fixtures.after.push(callback),
}))
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "owner" } }, error: null }),
    },
    rpc: (...args: unknown[]) => {
      const result = fixtures.rpc(...args)
      // Match the Supabase RPC builder used for deadline-bound budget checks.
      return Object.assign(result, { abortSignal: () => result })
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: fixtures.existing }),
          }),
        }),
      }),
    }),
  }),
}))
vi.mock("../lib/stox/market-server", () => ({
  quotes: fixtures.quotes,
  marketSession: async (exchange: string) => ({
    ...(
      await (
        await fetch(`https://api.upstox.com/v2/market/status/${exchange}`)
      ).json()
    ).data,
    asOf: new Date().toISOString(),
  }),
  resolveInstrument: async (key: string) =>
    key.startsWith("NSE_INDEX")
      ? { kind: "index", lotSize: 1, status: "active", exchange: "NSE" }
      : {
          kind: "equity",
          lotSize: 1,
          status: "active",
          exchange: key.startsWith("BSE") ? "BSE" : "NSE",
        },
  instrumentsByKeys: async () => [],
}))
import { POST, GET } from "../app/api/account/route"
import {
  GET as notificationsGET,
  POST as notificationsPOST,
} from "../app/api/notifications/route"

const key = listing.key
const order = {
  action: "trade",
  key,
  side: "buy",
  quantity: 2,
  id: "00000000-0000-4000-8000-000000000123",
}
const request = (body: unknown, signedIn = true) =>
  new Request("http://localhost/api/account", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(signedIn ? { Authorization: "Bearer fixture" } : {}),
    },
    body: JSON.stringify(body),
  })
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-only")
  vi.stubEnv("UPSTOX_ACCESS_TOKEN", "unit-test-only")
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ data: { status: "NORMAL_OPEN" } }))
  )
  fixtures.rpc.mockReset().mockResolvedValue({ data: true, error: null })
  fixtures.existing = null
  fixtures.after.length = 0
  fixtures.quotes.mockReset().mockResolvedValue({
    [key]: {
      ...fixtureQuote(key),
      source: "upstox",
      verifiedTime: true,
      asOf: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
    },
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("market conversion API", () => {
  const edit = {
    action: "convertToMarket",
    id: order.id,
    requestId: "00000000-0000-4000-8000-000000000777",
    expectedVersion: 0,
  }
  it("returns an acknowledged retry before requesting quotes or session state", async () => {
    const result = {
      ok: true,
      order: { id: order.id, status: "filled" },
      data: emptyAccount(),
    }
    fixtures.rpc.mockResolvedValue({ data: result, error: null })
    expect((await (await POST(request(edit))).json()).order.status).toBe(
      "filled"
    )
    expect(fixtures.quotes).not.toHaveBeenCalled()
    expect(fixtures.rpc).toHaveBeenCalledWith("replay_paper_conversion", {
      p_user: "owner",
      p_id: edit.id,
      p_request_id: edit.requestId,
      p_expected_version: 0,
    })
  })
  it("replays the original limit placement after its order has become a market order", async () => {
    fixtures.existing = {
      instrument_key: key,
      side: "buy",
      quantity: 2,
      order_type: "market",
      submitted_order_type: "limit",
      limit_price_paise: null,
      submitted_quantity: 2,
      submitted_limit_price_paise: 9000,
    }
    fixtures.rpc.mockResolvedValue({
      data: {
        ok: true,
        order: { id: order.id, status: "filled" },
        data: emptyAccount(),
      },
      error: null,
    })
    const response = await POST(
      request({ ...order, orderType: "limit", limitPricePaise: 9000 })
    )
    expect(response.status).toBe(200)
    expect((await response.json()).duplicate).toBe(true)
    expect(fixtures.quotes).not.toHaveBeenCalled()
  })
  it("fails closed outside regular sessions and does not call the conversion RPC", async () => {
    fixtures.existing = {
      instrument_key: key,
      side: "buy",
      status: "open",
      order_type: "limit",
      order_version: 0,
    }
    fixtures.rpc.mockImplementation(async (name: string) => ({
      data: name === "replay_paper_conversion" ? null : true,
      error: null,
    }))
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: { status: "NORMAL_CLOSE" } }))
    )
    expect((await POST(request(edit))).status).toBe(409)
    expect(
      fixtures.rpc.mock.calls.some(
        (call) => call[0] === "convert_paper_order_to_market"
      )
    ).toBe(false)
  })
  it("uses the authenticated owner, server quote, and expected version", async () => {
    fixtures.existing = {
      instrument_key: key,
      side: "buy",
      status: "open",
      order_type: "limit",
      order_version: 0,
    }
    fixtures.rpc.mockImplementation(async (name: string) => ({
      data:
        name === "replay_paper_conversion"
          ? null
          : name === "convert_paper_order_to_market"
            ? { ok: true, data: emptyAccount() }
            : true,
      error: null,
    }))
    expect(
      (await POST(request({ ...edit, price: 1, user_id: "attacker" }))).status
    ).toBe(200)
    expect(
      fixtures.rpc.mock.calls.find(
        (call) => call[0] === "convert_paper_order_to_market"
      )?.[1]
    ).toMatchObject({
      p_user: "owner",
      p_expected_version: 0,
      p_price_paise: 10000,
    })
  })
  it("rejects stale quotes and invalid input", async () => {
    expect((await POST(request({ ...edit, expectedVersion: -1 }))).status).toBe(
      400
    )
    fixtures.existing = {
      instrument_key: key,
      side: "buy",
      status: "open",
      order_type: "limit",
      order_version: 0,
    }
    fixtures.rpc.mockImplementation(async (name: string) => ({
      data: name === "replay_paper_conversion" ? null : true,
      error: null,
    }))
    fixtures.quotes.mockResolvedValue({
      [key]: { ...fixtureQuote(key), asOf: "2000-01-01T00:00:00Z" },
    })
    expect((await POST(request(edit))).status).toBe(409)
  })
})
describe("server-side paper execution", () => {
  it("queues limits when sessions are closed or market data is unavailable", async () => {
    const limit = { ...order, orderType: "limit", limitPricePaise: 9000 }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: { status: "NORMAL_CLOSE" } }))
    )
    expect((await POST(request(limit))).status).toBe(200)
    expect(fixtures.quotes).not.toHaveBeenCalled()
    expect(
      fixtures.rpc.mock.calls.find(
        (call) => call[0] === "submit_paper_order"
      )?.[1]
    ).toMatchObject({ p_price_paise: null, p_session_at: null })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("provider unavailable")
      })
    )
    expect(
      (
        await POST(
          request({ ...limit, id: "00000000-0000-4000-8000-000000000124" })
        )
      ).status
    ).toBe(200)
    expect((await POST(request(order))).status).not.toBe(200)
  })
  it("modifies a limit for the authenticated owner without trusting supplied stock or user fields", async () => {
    fixtures.existing = { instrument_key: key }
    expect(
      (
        await POST(
          request({
            action: "modify",
            id: order.id,
            requestId: order.id,
            expectedVersion: 0,
            quantity: 3,
            limitPricePaise: 8000,
            key: "attacker",
            user_id: "attacker",
          })
        )
      ).status
    ).toBe(200)
    expect(
      fixtures.rpc.mock.calls.find(
        (call) => call[0] === "modify_paper_order"
      )?.[1]
    ).toMatchObject({
      p_user: "owner",
      p_id: order.id,
      p_quantity: 3,
      p_limit_price_paise: 8000,
      p_expected_version: 0,
    })
  })
  it("checks original submission values after modification on duplicate placement", async () => {
    fixtures.existing = {
      id: order.id,
      instrument_key: key,
      side: "buy",
      quantity: 3,
      order_type: "limit",
      limit_price_paise: 8000,
      submitted_quantity: 2,
      submitted_limit_price_paise: 9000,
    }
    expect(
      (
        await POST(
          request({ ...order, orderType: "limit", limitPricePaise: 9000 })
        )
      ).status
    ).toBe(200)
    expect(fetch).not.toHaveBeenCalled()
  })
  it("protects notification APIs and validates paging cursors", async () => {
    expect(
      (
        await notificationsGET(
          new Request("http://localhost/api/notifications")
        )
      ).status
    ).toBe(401)
    for (const query of [
      "?before=abc",
      "?before=9223372036854775808",
      "?limit=51",
      "?limit=0",
    ])
      expect(
        (
          await notificationsGET(
            new Request(`http://localhost/api/notifications${query}`, {
              headers: { Authorization: "Bearer fixture" },
            })
          )
        ).status
      ).toBe(400)
    const response = await notificationsGET(
      new Request(
        "http://localhost/api/notifications?before=45&limit=20&unread=true",
        { headers: { Authorization: "Bearer fixture" } }
      )
    )
    expect(response.status).toBe(200)
    expect(fixtures.rpc).toHaveBeenCalledWith("list_order_notifications", {
      p_user: "owner",
      p_limit: 20,
      p_before: "45",
      p_unread: true,
    })
    expect(fixtures.quotes).not.toHaveBeenCalled()
  })
  it("marks read through an explicit watermark without accepting a caller's user ID", async () => {
    expect(
      (
        await notificationsPOST(
          request({ action: "readAll", throughId: "123", user_id: "attacker" })
        )
      ).status
    ).toBe(200)
    expect(fixtures.rpc).toHaveBeenCalledWith("mark_order_notifications_read", {
      p_user: "owner",
      p_id: null,
      p_through: "123",
    })
    expect(
      (await notificationsPOST(request({ action: "readAll" }))).status
    ).toBe(400)
    expect(
      (await notificationsPOST(request({ action: "read", id: "xyz" }))).status
    ).toBe(400)
  })
  it("rejects malformed account actions", async () => {
    expect((await POST(request(null))).status).toBe(400)
    expect((await POST(request([]))).status).toBe(400)
  })
  it("does not record cached stale holdings as a current valuation", async () => {
    const account = {
      ...emptyAccount(),
      holdings: [{ key, quantity: 1, costPaise: 10000 }],
    }
    fixtures.rpc.mockImplementation(async (name: string) => ({
      data: name === "read_paper_account" ? account : true,
      error: null,
    }))
    fixtures.quotes.mockResolvedValue({
      [key]: {
        ...fixtureQuote(key),
        asOf: new Date(Date.now() - 120000).toISOString(),
      },
    })
    const response = await GET(
      new Request("http://localhost/api/account", {
        headers: { Authorization: "Bearer fixture" },
      })
    )
    expect(response.status).toBe(200)
    await Promise.all(fixtures.after.map((callback) => callback()))
    expect(
      fixtures.rpc.mock.calls.some((call) => call[0] === "record_valuation")
    ).toBe(false)
  })
  it("requires authentication and whole-share orders", async () => {
    expect((await POST(request(order, false))).status).toBe(401)
    expect((await POST(request({ ...order, quantity: 0.5 }))).status).toBe(400)
    expect(
      (await POST(request({ ...order, key: indices[0].key }))).status
    ).toBe(400)
  })
  it("blocks closed sessions and stale or unverifiable prices", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: { status: "NORMAL_CLOSE" } }))
    )
    expect((await POST(request(order))).status).toBe(409)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: { status: "NORMAL_OPEN" } }))
    )
    fixtures.quotes.mockResolvedValue({
      [key]: {
        ...fixtureQuote(key),
        verifiedTime: true,
        asOf: new Date(Date.now() - 120000).toISOString(),
      },
    })
    expect((await POST(request(order))).status).toBe(409)
    fixtures.quotes.mockResolvedValue({
      [key]: {
        ...fixtureQuote(key),
        asOf: new Date().toISOString(),
        receivedAt: new Date().toISOString(),
        verifiedTime: false,
      },
    })
    expect((await POST(request(order))).status).toBe(409)
    expect(
      fixtures.rpc.mock.calls.some((c) => c[0] === "submit_paper_order")
    ).toBe(false)
  })
  it("checks the selected exchange independently", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json({
          data: {
            status: url.endsWith("/BSE") ? "NORMAL_CLOSE" : "NORMAL_OPEN",
          },
        })
      )
    )
    expect(
      (await POST(request({ ...order, key: key.replace("NSE_EQ", "BSE_EQ") })))
        .status
    ).toBe(409)
    expect((await POST(request(order))).status).toBe(200)
    expect(
      fixtures.rpc.mock.calls.filter((c) => c[0] === "submit_paper_order")
    ).toHaveLength(1)
  })
  it("uses the server price and verified user instead of browser-supplied values", async () => {
    expect(
      (await POST(request({ ...order, price: 0.01, user_id: "attacker" })))
        .status
    ).toBe(200)
    const execution = fixtures.rpc.mock.calls.find(
      (c) => c[0] === "submit_paper_order"
    )
    expect(execution?.[1]).toMatchObject({
      p_user: "owner",
      p_price_paise: 10000,
      p_quantity: 2,
    })
  })
  it("returns identical retries without another market request and rejects ID reuse", async () => {
    fixtures.existing = {
      id: order.id,
      instrument_key: key,
      side: "buy",
      quantity: 2,
      order_type: "market",
      limit_price_paise: null,
    }
    expect((await POST(request(order))).status).toBe(200)
    expect(fetch).not.toHaveBeenCalled()
    expect((await POST(request({ ...order, quantity: 3 }))).status).toBe(409)
  })
  it("validates integer-paise limit prices and sends only trusted execution observations", async () => {
    for (const invalid of [undefined, 0, -1, 9000.1, 1000000001])
      expect(
        (
          await POST(
            request({ ...order, orderType: "limit", limitPricePaise: invalid })
          )
        ).status
      ).toBe(400)
    expect(
      (await POST(request({ ...order, limitPricePaise: 9000 }))).status
    ).toBe(400)
    const response = await POST(
      request({
        ...order,
        orderType: "limit",
        limitPricePaise: 9000,
        price: 0.01,
      })
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("Server-Timing")).toContain("database;dur=")
    expect(
      fixtures.rpc.mock.calls.find(
        (call) => call[0] === "submit_paper_order"
      )?.[1]
    ).toMatchObject({
      p_order_type: "limit",
      p_limit_price_paise: 9000,
      p_price_paise: 10000,
      p_user: "owner",
    })
  })
  it("returns committed mutation state without loading quotes or metadata", async () => {
    const committed = { ...emptyAccount(), revision: 2, watchlist: [key] }
    fixtures.rpc.mockImplementation(async (name: string) => ({
      data: name === "update_paper_watchlist" ? committed : true,
      error: null,
    }))
    const response = await POST(
      request({ action: "watchlist", key, saved: true })
    )
    expect((await response.json()).data).toEqual(committed)
    expect(fixtures.quotes).not.toHaveBeenCalled()
    expect(fixtures.rpc.mock.calls.map((call) => call[0])).toEqual([
      "update_paper_watchlist",
    ])
  })
  it("cancels by authenticated owner and reads accounts without valuation on light polling", async () => {
    const cancelled = {
      ok: true,
      order: { id: order.id, status: "cancelled" },
      data: emptyAccount(),
    }
    fixtures.rpc.mockImplementation(async (name: string) => ({
      data: name === "cancel_paper_order" ? cancelled : emptyAccount(),
      error: null,
    }))
    expect(
      (
        await (
          await POST(
            request({ action: "cancel", id: order.id, user_id: "attacker" })
          )
        ).json()
      ).order.status
    ).toBe("cancelled")
    expect(fixtures.rpc).toHaveBeenCalledWith("cancel_paper_order", {
      p_user: "owner",
      p_id: order.id,
    })
    expect(
      (
        await GET(
          new Request("http://localhost/api/account?light=1", {
            headers: { Authorization: "Bearer fixture" },
          })
        )
      ).status
    ).toBe(200)
    expect(fixtures.after).toHaveLength(0)
    expect(fixtures.quotes).not.toHaveBeenCalled()
  })
})
