const price = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const volume = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 })
const valid = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value)

// Changes smaller than the displayed precision are unchanged, including -0.
export function changeDirection(value: number | null | undefined) {
  return !valid(value) || Math.abs(value) < 0.005
    ? "neutral"
    : value > 0
      ? "positive"
      : "negative"
}

export function formatCurrency(value: number | null | undefined): string {
  if (!valid(value)) return "—"
  return `${changeDirection(value) === "negative" ? "-" : ""}₹${price.format(Math.abs(value))}`
}

export function formatPercent(value: number | null | undefined): string {
  if (!valid(value)) return "—"
  const direction = changeDirection(value)
  return `${direction === "positive" ? "+" : direction === "negative" ? "-" : ""}${price.format(direction === "neutral" ? 0 : Math.abs(value))}%`
}

export function formatChange(
  value: number | null | undefined,
  percentage?: number | null
): string {
  if (!valid(value)) return "—"
  const direction = changeDirection(value)
  const amount = formatCurrency(direction === "neutral" ? 0 : Math.abs(value))
  const signed = `${direction === "positive" ? "+" : direction === "negative" ? "-" : ""}${amount}`
  return percentage === undefined
    ? signed
    : `${signed} (${valid(percentage) ? price.format(Math.abs(percentage)) + "%" : "—"})`
}

export function formatVolume(value: number | null | undefined): string {
  return valid(value) && value > 0 ? volume.format(value) : "—"
}

/** Clean provider typography without guessing or expanding legal company names. */
export function displayName(value: string | null | undefined): string {
  if (!value?.trim()) return "Not available"
  let name = value.trim().replace(/\s+/g, " ")
  // Drop only an incomplete trailing qualifier; preserve complete qualifiers.
  const open = name.lastIndexOf("(")
  if (open >= 0 && !name.slice(open).includes(")"))
    name = name.slice(0, open).trim()
  name = name
    .replace(/\b(?:LIMITED|LTD\.?)\b\.?/gi, "Ltd")
    .replace(/\b(?:PRIVATE|PVT\.?)\b\.?/gi, "Pvt")
  const acronyms = new Set([
    "IT",
    "ITC",
    "TCS",
    "HDFC",
    "ICICI",
    "SBI",
    "NSE",
    "BSE",
    "ETF",
    "ETFS",
    "NIFTY",
    "BANKNIFTY",
    "L&T",
    "IDFC",
    "PVR",
    "IRCTC",
    "ONGC",
    "NTPC",
    "BHEL",
    "GAIL",
    "NHPC",
    "IPO",
  ])
  return name
    .split(" ")
    .map((word, index) => {
      const key = word.replace(/^[([]|[),.]$/g, "").toUpperCase()
      if (acronyms.has(key)) return word.toUpperCase()
      if (index > 0 && /^(and|of|the|for)$/i.test(word))
        return word.toLowerCase()
      return word.replace(
        /[A-Za-z][A-Za-z’']*/g,
        (part) => part[0].toUpperCase() + part.slice(1).toLowerCase()
      )
    })
    .join(" ")
}

export function symbolInitials(symbol: string): string {
  return (
    symbol
      .replace(/[^a-z]/gi, "")
      .slice(0, 2)
      .toUpperCase() || "—"
  )
}
