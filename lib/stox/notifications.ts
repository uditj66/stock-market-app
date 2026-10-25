import { money, type OrderNotification } from "./domain"

export const notificationTitles: Record<OrderNotification["kind"], string> = {
  placed: "Order placed",
  cancelled: "Order cancelled",
  executed: "Order executed",
  modified: "Order modified",
  rejected: "Order rejected",
}
export function notificationDescription(event: OrderNotification) {
  const { order, previous, symbol, exchange } = event.details
  const price =
    event.kind === "executed" ? order.pricePaise : order.limitPricePaise
  const description = `${symbol} · ${exchange} · ${order.orderType} ${order.side} · ${order.quantity.toLocaleString("en-IN")} shares${price == null ? "" : ` at ${money(price / 100)}`}`
  return event.kind === "modified" && previous
    ? `${description}. Previously ${previous.quantity.toLocaleString("en-IN")} shares at ${money(previous.limitPricePaise == null ? null : previous.limitPricePaise / 100)}.`
    : event.kind === "rejected"
      ? `${description}. ${order.reason ?? "The reservation was released."}`
      : description
}
export function notificationToast(event: OrderNotification) {
  const order = event.details.order
  if (event.kind === "executed")
    return `Paper ${order.side} filled at ${money(order.pricePaise == null ? null : order.pricePaise / 100)}.`
  if (event.kind === "placed" && order.status === "open")
    return "Limit order open until filled or cancelled."
  if (event.kind === "cancelled")
    return "Order cancelled. Reservation released."
  if (event.kind === "modified") return "Limit order modified."
  return `${notificationTitles[event.kind]} · ${event.details.symbol}`
}
export function mergeNotifications(
  current: OrderNotification[],
  incoming: OrderNotification[],
  limit = 50
) {
  const byId = new Map(current.map((event) => [event.id, event]))
  for (const event of incoming) {
    const previous = byId.get(event.id)
    byId.set(
      event.id,
      previous?.readAt && !event.readAt
        ? { ...event, readAt: previous.readAt }
        : event
    )
  }
  return [...byId.values()]
    .sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? -1 : 1))
    .slice(0, limit)
}
export function relativeNotificationTime(at: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(at)) / 1000))
  if (seconds < 60) return "Just now"
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}
