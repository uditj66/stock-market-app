export function csvRows(text: string): string[][] {
  const rows: string[][] = [],
    row: string[] = []
  let field = "",
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = !quoted
    } else if (c === "," && !quoted) {
      row.push(field.trim())
      field = ""
    } else if (c === "\n" && !quoted) {
      row.push(field.trim())
      rows.push([...row])
      row.length = 0
      field = ""
    } else if (c !== "\r") field += c
  }
  if (quoted) throw new Error("Unterminated CSV field")
  if (field || row.length) {
    row.push(field.trim())
    rows.push(row)
  }
  return rows
}
export function constituentIsins(text: string, minimum: number): string[] {
  const rows = csvRows(text),
    header = rows.shift() ?? [],
    col = header.findIndex((v) => /ISIN/i.test(v))
  if (col < 0) throw new Error("Missing ISIN header")
  const isins = [
    ...new Set(
      rows.map((r) => r[col]).filter((v) => /^IN[A-Z0-9]{10}$/.test(v ?? ""))
    ),
  ]
  if (isins.length < minimum) throw new Error("Incomplete constituent file")
  return isins
}
