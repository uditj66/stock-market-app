import { describe, expect, it } from "vitest"
import {
  clearOrdersReturn,
  legacyActivityRedirect,
  orderUrl,
  readOrdersReturn,
  saveOrdersReturn,
  validOrderId,
} from "../lib/stox/orders-routing"
const id = "00000000-0000-4000-8000-000000000001"
describe("order routing and return context", () => {
  it("canonicalizes legacy selection before view and keeps history filters", () => {
    expect(legacyActivityRedirect({ order: id, view: "all", q: "bank" })).toBe(
      orderUrl(id)
    )
    expect(
      legacyActivityRedirect({ view: "all", side: ["buy", "sell"], q: "bank" })
    ).toBe("/activity/all?side=buy&side=sell&q=bank")
    expect(legacyActivityRedirect({ status: "open" })).toBeNull()
    expect(validOrderId("all")).toBe(false)
    expect(validOrderId("../../auth")).toBe(false)
  })
  it("keeps return context isolated by account and rejects external or malformed navigation", () => {
    const records = new Map<string, string>()
    const storage = {
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => {
        records.set(key, value)
      },
      removeItem: (key: string) => {
        records.delete(key)
      },
    }
    const context = {
      url: "/activity/all?status=open",
      count: 100,
      scrollY: 1400,
      orderId: id,
    }
    saveOrdersReturn(storage, "owner", context)
    expect(readOrdersReturn(storage, "owner")).toEqual(context)
    expect(readOrdersReturn(storage, "other")).toBeNull()
    saveOrdersReturn(storage, "owner", {
      ...context,
      url: "https://example.com/activity/all",
    })
    expect(readOrdersReturn(storage, "owner")).toBeNull()
    saveOrdersReturn(storage, "owner", {
      ...context,
      url: "/activity/all/../../auth",
    })
    expect(readOrdersReturn(storage, "owner")).toBeNull()
    saveOrdersReturn(storage, "owner", { ...context, count: -1 })
    expect(readOrdersReturn(storage, "owner")).toBeNull()
    clearOrdersReturn(storage, "owner")
    expect(records.size).toBe(0)
    expect(
      readOrdersReturn(
        {
          getItem: () => {
            throw Error("blocked")
          },
        },
        "owner"
      )
    ).toBeNull()
  })
})
