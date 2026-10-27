export const orderUrl = (id: string) => `/activity/${encodeURIComponent(id)}`
export const validOrderId = (id: string) =>
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)
export function legacyActivityRedirect(
  params: Record<string, string | string[] | undefined>
) {
  const first = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value[0] : value
  const order = first(params.order)
  if (order && validOrderId(order)) return orderUrl(order)
  if (first(params.view) !== "all") return null
  const next = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (key === "order" || key === "view" || value == null) continue
    for (const entry of Array.isArray(value) ? value : [value])
      next.append(key, entry)
  }
  return `/activity/all${next.size ? `?${next}` : ""}`
}
export type OrdersReturn = {
  url: string
  count: number
  scrollY: number
  orderId: string
}
const storageKey = (owner: string) => `stox:orders-return:v1:${owner}`
export function readOrdersReturn(
  storage: Pick<Storage, "getItem">,
  owner: string
): OrdersReturn | null {
  try {
    const value = JSON.parse(storage.getItem(storageKey(owner)) ?? "null")
    if (
      !value ||
      typeof value.url !== "string" ||
      !/^\/activity(?:\/all)?(?:\?|$)/.test(value.url) ||
      !validOrderId(value.orderId) ||
      !Number.isSafeInteger(value.count) ||
      value.count < 50 ||
      !Number.isFinite(value.scrollY) ||
      value.scrollY < 0
    )
      return null
    return value
  } catch {
    return null
  }
}
export function saveOrdersReturn(
  storage: Pick<Storage, "setItem">,
  owner: string,
  value: OrdersReturn
) {
  try {
    storage.setItem(storageKey(owner), JSON.stringify(value))
  } catch {
    /* Navigation still works when storage is unavailable. */
  }
}
export function clearOrdersReturn(
  storage: Pick<Storage, "removeItem">,
  owner: string
) {
  try {
    storage.removeItem(storageKey(owner))
  } catch {
    /* Storage may be unavailable. */
  }
}
