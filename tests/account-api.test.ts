import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { listing, indices, fixtureQuote, emptyAccount } from "./fixtures"

const fixtures = vi.hoisted(() => ({
  rpc: vi.fn(),
  existing: null as unknown,
  quotes: vi.fn(),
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
  fixtures.quotes.mockResolvedValue({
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

describe("server-side paper execution", () => {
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
      fixtures.rpc.mock.calls.some((c) => c[0] === "execute_paper_trade")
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
      fixtures.rpc.mock.calls.filter((c) => c[0] === "execute_paper_trade")
    ).toHaveLength(1)
  })
  it("uses the server price and verified user instead of browser-supplied values", async () => {
    expect(
      (await POST(request({ ...order, price: 0.01, user_id: "attacker" })))
        .status
    ).toBe(200)
    const execution = fixtures.rpc.mock.calls.find(
      (c) => c[0] === "execute_paper_trade"
    )
    expect(execution?.[1]).toMatchObject({
      p_user: "owner",
      p_price: 100,
      p_quantity: 2,
    })
  })
  it("returns identical retries without another market request and rejects ID reuse", async () => {
    fixtures.existing = {
      id: order.id,
      instrument_key: key,
      side: "buy",
      quantity: 2,
    }
    expect((await POST(request(order))).status).toBe(200)
    expect(fetch).not.toHaveBeenCalled()
    expect((await POST(request({ ...order, quantity: 3 }))).status).toBe(409)
  })
})
