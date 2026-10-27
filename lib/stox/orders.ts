import type { Account, PaperOrder, Trade } from "./domain"
import type { Instrument } from "./catalogue"

export type OrderRow = PaperOrder & { trade?: Trade }
export type OrderFilters = {
  product: string[]
  type: string[]
  company: string[]
  status: string[]
  side: string[]
  from: string
  to: string
  search: string
}
export const emptyOrderFilters: OrderFilters = {
  product: [],
  type: [],
  company: [],
  status: [],
  side: [],
  from: "",
  to: "",
  search: "",
}
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})
export function orderDay(timestamp: string) {
  if (!Number.isFinite(Date.parse(timestamp))) return ""
  const parts = dayFormatter.formatToParts(new Date(timestamp))
  return ["year", "month", "day"]
    .map((part) => parts.find((p) => p.type === part)?.value)
    .join("-")
}
export function orderRows(account: Account): OrderRow[] {
  const trades = new Map(account.trades.map((trade) => [trade.id, trade]))
  const orders = account.orders ?? []
  const ids = new Set(orders.map((order) => order.id))
  return [
    ...orders.map((order) => ({ ...order, trade: trades.get(order.id) })),
    ...account.trades
      .filter((trade) => !ids.has(trade.id))
      .map((trade): OrderRow => ({
        id: trade.id,
        key: trade.key,
        side: trade.side,
        orderType: "market",
        quantity: trade.quantity,
        limitPricePaise: null,
        status: "filled",
        createdAt: trade.createdAt,
        updatedAt: trade.createdAt,
        pricePaise: trade.pricePaise,
        quoteAt: null,
        reason: null,
        trade,
      })),
  ].sort(
    (a, b) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      a.id.localeCompare(b.id)
  )
}
export function filterOrders(
  rows: OrderRow[],
  filters: OrderFilters,
  instruments: Record<string, Instrument>
) {
  const query = filters.search.trim().toLocaleLowerCase("en-IN")
  return rows.filter((order) => {
    const instrument = instruments[order.key]
    const day = orderDay(order.createdAt)
    return (
      (!filters.product.length ||
        filters.product.includes(
          instrument?.kind === "etf" ? "etf" : "equity"
        )) &&
      (!filters.type.length || filters.type.includes(order.orderType)) &&
      (!filters.company.length || filters.company.includes(order.key)) &&
      (!filters.status.length || filters.status.includes(order.status)) &&
      (!filters.side.length || filters.side.includes(order.side)) &&
      (!filters.from || day >= filters.from) &&
      (!filters.to || day <= filters.to) &&
      (!query ||
        `${instrument?.name ?? ""} ${instrument?.symbol ?? ""} ${order.key}`
          .toLocaleLowerCase("en-IN")
          .includes(query))
    )
  })
}
export function readOrderFilters(params: URLSearchParams): OrderFilters {
  return {
    product: params
      .getAll("product")
      .filter((v) => ["equity", "etf"].includes(v)),
    type: params.getAll("type").filter((v) => ["market", "limit"].includes(v)),
    company: params.getAll("company"),
    status: params
      .getAll("status")
      .filter((v) => ["open", "filled", "cancelled", "rejected"].includes(v)),
    side: params.getAll("side").filter((v) => ["buy", "sell"].includes(v)),
    from: validDay(params.get("from")),
    to: validDay(params.get("to")),
    search: params.get("q") ?? "",
  }
}
function validDay(value: string | null) {
  return value &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    orderDay(`${value}T12:00:00+05:30`) === value
    ? value
    : ""
}
export function writeOrderFilters(
  params: URLSearchParams,
  filters: OrderFilters
) {
  for (const key of ["product", "type", "company", "status", "side"] as const) {
    params.delete(key)
    for (const value of filters[key]) params.append(key, value)
  }
  for (const [key, value] of [
    ["from", filters.from],
    ["to", filters.to],
    ["q", filters.search],
  ]) {
    if (value) params.set(key, value)
    else params.delete(key)
  }
  return params
}
