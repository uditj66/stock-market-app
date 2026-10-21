import type { Instrument } from "./catalogue"
import { money } from "./domain"

export type MarketUnit = "currency" | "index"

const points = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatMarketValue(
  value: number | null | undefined,
  unit: MarketUnit = "currency"
) {
  if (value == null || !Number.isFinite(value)) return "—"
  return unit === "index" ? points.format(value) : money(value)
}

export function formatInstrumentValue(
  value: number | null | undefined,
  kind: Instrument["kind"]
) {
  return formatMarketValue(value, kind === "index" ? "index" : "currency")
}

export function formatMarketChange(
  value: number | null | undefined,
  unit: MarketUnit = "currency"
) {
  if (value == null || !Number.isFinite(value)) return "—"
  return `${value < 0 ? "−" : "+"}${formatMarketValue(Math.abs(value), unit)}`
}
