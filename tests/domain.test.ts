import { describe, expect, it } from "vitest"
import {
  analytics,
  normalizeHistory,
  normalizeQuotes,
} from "../lib/stox/domain"
import { fixtureQuote, listing, emptyAccount } from "./fixtures"
import { filterSchema } from "../lib/stox/query"
describe("real market normalization and analytics", () => {
  it("maps canonical instrument keys and preserves null and zero values", () => {
    const result = normalizeQuotes({
      "NSE_EQ:CANBK": {
        instrument_token: listing.key,
        last_price: 100,
        volume: null,
        lower_circuit_limit: 90,
        upper_circuit_limit: 110,
        timestamp: "1792400400000",
        ohlc: { open: 0, close: 98 },
      },
    })
    expect(result[listing.key].price).toBe(100)
    expect(result[listing.key].volume).toBeNull()
    expect(result[listing.key].open).toBe(0)
    expect(result[listing.key].lowerCircuit).toBe(90)
    expect(result[listing.key].upperCircuit).toBe(110)
    expect(result[listing.key].verifiedTime).toBe(true)
  })
  it("retains daily change after OHLC close becomes today's closing price", () => {
    const data = normalizeQuotes({
      quote: {
        instrument_token: listing.key,
        last_price: 122,
        net_change: 3.71,
        ohlc: { close: 122 },
      },
    })[listing.key]
    expect(data.change).toBe(3.71)
    expect(data.close).toBeCloseTo(118.29)
    expect(data.changePct).toBeCloseTo(3.13636, 4)
    expect(
      normalizeQuotes({
        quote: {
          instrument_token: listing.key,
          last_price: 122,
          net_change: 0,
          ohlc: { close: 120 },
        },
      })[listing.key].changePct
    ).toBe(0)
  })
  it("sorts and deduplicates valid historical candles", () => {
    expect(
      normalizeHistory([
        ["2026-10-19T09:00:00Z", 0, 0, 0, 100],
        ["bad", 0, 0, 0, 1],
        ["2026-10-18T09:00:00Z", 0, 0, 0, 90],
        ["2026-10-19T09:00:00Z", 0, 0, 0, 101],
      ]).map((p) => p.value)
    ).toEqual([90, 101])
  })
  it("starts a real new account empty and includes cash in returns", () => {
    const account = emptyAccount()
    expect(analytics(account, {}).total).toBe(10000000)
    account.cashPaise -= 90000
    account.holdings = [{ key: listing.key, quantity: 10, costPaise: 90000 }]
    const a = analytics(account, { [listing.key]: fixtureQuote() })
    expect(a.total).toBe(10010000)
    expect(a.unrealised).toBe(10000)
    expect(a.returnPct).toBeCloseTo(0.1)
    expect(analytics(account, {}).total).toBeNull()
  })
  it("rejects invalid ranges but preserves zero and negative ratio bounds", () => {
    expect(filterSchema.safeParse({ priceMin: 10, priceMax: 1 }).success).toBe(
      false
    )
    expect(filterSchema.parse({ peMin: -10, peMax: 0 })).toMatchObject({
      peMin: -10,
      peMax: 0,
    })
  })
})
