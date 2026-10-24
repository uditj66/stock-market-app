import type { ScreenRow } from "./catalogue"
import { filterSchema, pageSchema } from "./query"

export type ScreenDraft = Record<string, string>
export const screenDefaults: ScreenDraft = {
  exchange: "NSE",
  sort: "volume",
  direction: "desc",
  pageSize: "50",
  page: "1",
  universe: "all",
}
export const numericFilters = [
  ["priceMin", "Min price ₹"],
  ["priceMax", "Max price ₹"],
  ["changeMin", "Min 1D change %"],
  ["changeMax", "Max 1D change %"],
  ["volumeMin", "Min volume"],
  ["peMin", "Min P/E"],
  ["peMax", "Max P/E"],
  ["pbMin", "Min P/B"],
  ["pbMax", "Max P/B"],
  ["roeMin", "Min ROE %"],
  ["roceMin", "Min ROCE %"],
] as const
export const screenSorts = [
  ["name", "Company"],
  ["price", "Price"],
  ["change", "1D change"],
  ["pe", "P/E"],
  ["pb", "P/B"],
  ["roe", "ROE"],
  ["roce", "ROCE"],
  ["volume", "Volume"],
] as const
export const screenPresets = {
  gainers: {
    label: "Gainers",
    description: "1D change above 0%, highest first.",
    values: { sort: "change", direction: "desc", changeMin: "0.01" },
  },
  losers: {
    label: "Losers",
    description: "1D change below 0%, lowest first.",
    values: { sort: "change", direction: "asc", changeMax: "-0.01" },
  },
  volume: {
    label: "High volume",
    description: "Volume of at least 1, highest first.",
    values: { sort: "volume", direction: "desc", volumeMin: "1" },
  },
  value: {
    label: "Value & profitability",
    description: "P/E above 0 and up to 25; ROE and ROCE at least 10%.",
    values: {
      sort: "pe",
      direction: "asc",
      peMin: "0.01",
      peMax: "25",
      roeMin: "10",
      roceMin: "10",
      hasFinancialData: "true",
    },
  },
} satisfies Record<
  string,
  { label: string; description: string; values: ScreenDraft }
>
export type ScreenPreset = keyof typeof screenPresets

export function readScreenDraft(params: URLSearchParams): ScreenDraft {
  // Empty optional URL values behave like omitted values. Legacy empty exchange
  // explicitly selected both exchanges, so retain that one exception.
  const entries = Object.fromEntries(
    [...params].filter(([key, value]) => value !== "" || key === "exchange")
  )
  if (entries.exchange === "") entries.exchange = "both"
  if (entries.sort === "gainers" || entries.sort === "losers") {
    entries.direction ??= entries.sort === "gainers" ? "desc" : "asc"
    entries.sort = "change"
  } else if (entries.sort && !entries.direction) {
    entries.direction = ["volume", "roe"].includes(entries.sort)
      ? "desc"
      : "asc"
  }
  return { ...screenDefaults, ...entries }
}
export function screenParams(draft: ScreenDraft) {
  return new URLSearchParams(
    Object.entries(draft)
      .filter(([, value]) => value !== "")
      .sort(([a], [b]) => a.localeCompare(b))
  ).toString()
}
export function screenErrors(draft: ScreenDraft): Record<string, string> {
  const errors: Record<string, string> = {}
  const clean = Object.fromEntries(
    Object.entries(draft).filter(([, v]) => v !== "")
  )
  const parsed = filterSchema.safeParse(clean)
  if (!parsed.success)
    for (const issue of parsed.error.issues)
      errors[String(issue.path[0] ?? "filters")] = issue.message
  if (!pageSchema.safeParse(draft.page).success)
    errors.page = "Enter a valid page number."
  for (const [min, max] of [
    ["priceMin", "priceMax"],
    ["changeMin", "changeMax"],
    ["peMin", "peMax"],
    ["pbMin", "pbMax"],
  ]) {
    if (draft[min] && draft[max] && Number(draft[min]) > Number(draft[max])) {
      errors[min] = errors[max] = "Minimum must not exceed maximum."
      delete errors.filters
    }
  }
  return errors
}
export function selectScreenPreset(
  draft: ScreenDraft,
  next: string
): ScreenDraft {
  const result: ScreenDraft = { ...draft, page: "1" }
  const previous = screenPresets[draft.preset as ScreenPreset]
  if (previous)
    for (const [key, value] of Object.entries(previous.values)) {
      if (result[key] === value) delete result[key]
    }
  if (next && next !== draft.preset && next in screenPresets) {
    Object.assign(result, screenPresets[next as ScreenPreset].values, {
      preset: next,
    })
  } else delete result.preset
  return { ...screenDefaults, ...result }
}
export function groupScreenRows(rows: ScreenRow[], both: boolean) {
  if (!both) return rows.map((row) => [row])
  const groups = new Map<string, ScreenRow[]>()
  for (const row of rows) {
    const key = row.isin || row.key
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return [...groups.values()]
}
