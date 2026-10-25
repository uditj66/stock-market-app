import { describe, expect, it } from "vitest"
import type { OrderNotification } from "../lib/stox/domain"
import {
  mergeNotifications,
  notificationDescription,
  notificationToast,
} from "../lib/stox/notifications"
const event = (id: string): OrderNotification => ({
  id,
  orderId: "one",
  kind: "placed",
  readAt: null,
  createdAt: new Date().toISOString(),
  details: {
    symbol: "TEST",
    name: "Test Ltd",
    exchange: "NSE",
    previous: null,
    order: {
      id: "one",
      key: "NSE_EQ|TEST",
      side: "buy",
      quantity: 2,
      orderType: "limit",
      limitPricePaise: 9000,
      status: "open",
      pricePaise: null,
      quoteAt: null,
      reason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  },
})
describe("notification delivery reconciliation", () => {
  it("deduplicates deliveries and sorts identity cursors without losing integer precision", () => {
    const a = event("9007199254740992"),
      b = event("9007199254740993")
    expect(mergeNotifications([a], [a, b]).map((n) => n.id)).toEqual([
      b.id,
      a.id,
    ])
  })
  it("does not turn an acknowledged read back into unread on a late response", () => {
    const a = event("1")
    expect(
      mergeNotifications([{ ...a, readAt: "2026-10-25T10:00:00Z" }], [a])[0]
        .readAt
    ).toBe("2026-10-25T10:00:00Z")
  })
  it("describes changes from immutable before/after values and uses execution prices only for fills", () => {
    const a = event("1")
    const changed = {
      ...a,
      kind: "modified" as const,
      details: {
        ...a.details,
        previous: { ...a.details.order, quantity: 1, limitPricePaise: 10000 },
      },
    }
    expect(notificationDescription(changed)).toContain(
      "Previously 1 shares at ₹100.00"
    )
    expect(notificationDescription(a)).toContain("2 shares at ₹90.00")
    expect(
      notificationToast({
        ...a,
        kind: "executed",
        details: {
          ...a.details,
          order: { ...a.details.order, status: "filled", pricePaise: 8900 },
        },
      })
    ).toContain("₹89.00")
  })
})
