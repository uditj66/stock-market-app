import { describe, expect, it } from "vitest"
import { emptyAccount, listing } from "./fixtures"
import {
  emptyOrderFilters,
  filterOrders,
  orderDay,
  orderRows,
  readOrderFilters,
  writeOrderFilters,
} from "../lib/stox/orders"
import type { PaperOrder } from "../lib/stox/domain"

const order: PaperOrder = {
  id: "one",
  key: listing.key,
  side: "buy",
  quantity: 2,
  orderType: "limit",
  limitPricePaise: 9000,
  pricePaise: null,
  status: "open",
  createdAt: "2026-10-26T18:30:00Z",
  updatedAt: "2026-10-26T18:30:00Z",
  quoteAt: null,
  reason: null,
}
describe("order history", () => {
  it("uses IST placement dates across midnight", () => {
    expect(orderDay("2026-10-26T18:29:59Z")).toBe("2026-10-26")
    expect(orderDay(order.createdAt)).toBe("2026-10-27")
    expect(orderDay("invalid")).toBe("")
  })
  it("joins trades once and retains unmatched legacy trades in newest-first order", () => {
    const account = emptyAccount()
    account.orders = [{ ...order, status: "filled", pricePaise: 8900 }]
    account.trades = [
      {
        id: "one",
        key: listing.key,
        side: "buy",
        quantity: 2,
        pricePaise: 8900,
        createdAt: order.createdAt,
        realisedPaise: 0,
      },
      {
        id: "legacy",
        key: listing.key,
        side: "sell",
        quantity: 1,
        pricePaise: 10000,
        createdAt: "2026-10-27T10:00:00Z",
        realisedPaise: 0,
      },
    ]
    const rows = orderRows(account)
    expect(rows.map((row) => row.id)).toEqual(["legacy", "one"])
    expect(rows[1].trade?.pricePaise).toBe(8900)
    expect(rows[0].status).toBe("filled")
  })
  it("combines OR selections within categories and AND across categories, with inclusive dates", () => {
    const account = emptyAccount()
    account.orders = [order, { ...order, id: "two", side: "sell" }]
    const filters = {
      ...emptyOrderFilters,
      type: ["market", "limit"],
      status: ["open"],
      side: ["buy"],
      from: "2026-10-27",
      to: "2026-10-27",
      search: listing.symbol.toLowerCase(),
    }
    expect(
      filterOrders(orderRows(account), filters, { [listing.key]: listing }).map(
        (row) => row.id
      )
    ).toEqual(["one"])
    expect(
      filterOrders(
        orderRows(account),
        { ...filters, to: "2026-10-26" },
        { [listing.key]: listing }
      )
    ).toHaveLength(0)
    expect(
      filterOrders(
        orderRows(account),
        { ...emptyOrderFilters, search: "missing" },
        {}
      )
    ).toHaveLength(0)
  })
  it("round-trips filters without removing selection or view and ignores malformed URL choices", () => {
    const filters = {
      ...emptyOrderFilters,
      company: [listing.key],
      type: ["limit"],
      side: ["buy", "sell"],
      from: "2026-10-27",
      search: "bank",
    }
    const params = writeOrderFilters(
      new URLSearchParams("view=all&order=one"),
      filters
    )
    expect(readOrderFilters(params)).toEqual(filters)
    expect(params.get("order")).toBe("one")
    expect(
      readOrderFilters(
        new URLSearchParams("from=2026-02-30&status=bogus&type=fake")
      ).from
    ).toBe("")
  })
})
