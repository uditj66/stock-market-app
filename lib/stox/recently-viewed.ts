import type { Instrument } from "./catalogue"
export const RECENT_KEY = "stox:recently-viewed:v1"
export function validRecent(value: unknown): Instrument[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value
    .filter((i): i is Instrument => {
      if (
        !i ||
        typeof i.key !== "string" ||
        !/^(NSE|BSE)_EQ\|/.test(i.key) ||
        !["equity", "etf"].includes(i.kind) ||
        !["NSE", "BSE"].includes(i.exchange) ||
        typeof i.symbol !== "string" ||
        typeof i.name !== "string" ||
        i.status !== "active" ||
        seen.has(i.key)
      )
        return false
      seen.add(i.key)
      return true
    })
    .slice(0, 8)
}
export function readRecent(): Instrument[] {
  try {
    return validRecent(JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"))
  } catch {
    return []
  }
}
export function rememberInstrument(instrument: Instrument) {
  if (
    !["equity", "etf"].includes(instrument.kind) ||
    instrument.status !== "active"
  )
    return
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify(validRecent([instrument, ...readRecent()]))
    )
    window.dispatchEvent(new Event("stox:recently-viewed"))
  } catch {
    /* Storage is optional; research works without it. */
  }
}
