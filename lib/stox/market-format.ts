import type { Instrument } from "./catalogue"
import { money } from "./domain"
import { changeDirection, formatChange, formatPercent } from "./format"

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
  unit: MarketUnit = "currency",
  percentage?: number | null
) {
  const direction = changeDirection(value)
  const amount =
    value == null || !Number.isFinite(value)
      ? "—"
      : unit === "currency"
        ? formatChange(value).replace("-", "−")
        : `${direction === "negative" ? "−" : direction === "positive" ? "+" : ""}${formatMarketValue(direction === "neutral" ? 0 : Math.abs(value), unit)}`
  if (percentage === undefined) return amount
  const percent =
    percentage == null
      ? "—"
      : amount === "—"
        ? formatPercent(percentage)
        : formatPercent(Math.abs(percentage)).replace(/^\+/, "")
  return `${amount} (${percent})`
}
