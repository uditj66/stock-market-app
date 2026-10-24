export const CHART_DATA_PAGE_SIZE = 25
export function chartDataPage<T>(rows: readonly T[], requested: number) {
  const pages = Math.max(1, Math.ceil(rows.length / CHART_DATA_PAGE_SIZE))
  const page = Math.min(
    pages,
    Math.max(1, Number.isFinite(requested) ? Math.trunc(requested) : 1)
  )
  const offset = (page - 1) * CHART_DATA_PAGE_SIZE
  return {
    page,
    pages,
    rows: rows.slice(offset, offset + CHART_DATA_PAGE_SIZE),
    start: rows.length ? offset + 1 : 0,
    end: Math.min(offset + CHART_DATA_PAGE_SIZE, rows.length),
  }
}
const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
export function chartDataTime(value: string) {
  return Number.isFinite(Date.parse(value))
    ? `${time.format(new Date(value))} IST`
    : "Not available"
}
