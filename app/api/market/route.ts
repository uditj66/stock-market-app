import { INDEX_KEYS } from "@/lib/stox/catalogue"
import {
  resolveInstrument,
  instrumentsByKeys,
  searchMarket,
  screenMarket,
  coverage,
  fundamentals,
  quotes,
  history,
  marketSession,
  tradingSessions,
} from "@/lib/stox/market-server"
import { AppError, failure } from "@/lib/stox/server"
import { pageSchema, queryFilters } from "@/lib/stox/query"
import { ZodError } from "zod"
import {
  CHART_RANGES,
  CHART_INTERVALS,
  marketDate,
  type ChartRange,
} from "@/lib/stox/chart-history"
export async function GET(request: Request) {
  try {
    const p = new URL(request.url).searchParams,
      type = p.get("type") ?? "quotes",
      page = pageSchema.parse(p.get("page") ?? 1)
    if (type === "search") {
      const q = (p.get("q") ?? "").trim(),
        exchange = p.get("exchange") ?? "",
        kind = p.get("kind") ?? ""
      if (
        q.length > 100 ||
        !["", "NSE", "BSE"].includes(exchange) ||
        !["", "equity", "etf", "index"].includes(kind)
      )
        throw new AppError("INVALID_INPUT", "Invalid search filters.")
      return Response.json(await searchMarket(q, exchange, kind, page))
    }
    if (type === "screen")
      return Response.json(await screenMarket(queryFilters(p), page))
    if (type === "coverage") return Response.json({ data: await coverage() })
    if (type === "instrument") {
      const i = await resolveInstrument(p.get("key") ?? "")
      if (!i)
        throw new AppError("NOT_FOUND", "This listing was not found.", 404)
      return Response.json({
        data: i,
        fundamentals: i.isin ? await fundamentals(i.isin) : null,
      })
    }
    const keys = [
      ...new Set(
        (p.get("keys") ?? INDEX_KEYS.join(",")).split(",").filter(Boolean)
      ),
    ]
    if (keys.length > 100 || keys.some((k) => k.length > 150))
      throw new AppError(
        "INVALID_INPUT",
        "Request at most 100 valid instrument keys."
      )
    if (type === "lookup")
      return Response.json({ data: await instrumentsByKeys(keys) })
    if (type === "history") {
      const format = p.get("format") ?? "line",
        interval = p.get("interval") ?? "5"
      if (
        !["line", "candles"].includes(format) ||
        !["1", "5", "15", "60", "day"].includes(interval) ||
        (p.get("range") === "1D" && interval === "day")
      )
        throw new AppError(
          "INVALID_INPUT",
          "Choose a valid chart format and interval."
        )
      const key = p.get("key") ?? "",
        range = p.get("range") ?? "1M"
      if (
        !CHART_RANGES.includes(range as ChartRange) ||
        !(await resolveInstrument(key))
      )
        throw new AppError(
          "INVALID_INPUT",
          "Choose a valid listing and chart range."
        )
      const data = await history(
        key,
        range,
        format,
        range === "1D"
          ? interval
          : CHART_INTERVALS[range as ChartRange].interval
      )
      const sessionDate =
        range === "1D" && data.length ? marketDate(data.at(-1).time) : null
      return Response.json({
        data,
        sessionDate,
        ...(format === "candles" && range === "1D"
          ? {
              sessions: await tradingSessions(
                key.startsWith("BSE") ? "BSE" : "NSE",
                sessionDate ?? undefined
              ),
            }
          : {}),
      })
    }
    if (type !== "quotes")
      throw new AppError("INVALID_INPUT", "Unknown market request.")
    const listed = await instrumentsByKeys(keys)
    const data = await quotes(listed.map((i) => i.key))
    const [nse, bse] = await Promise.all([
      marketSession("NSE"),
      marketSession("BSE"),
    ])
    return Response.json(
      { data, instruments: listed, sessions: { NSE: nse, BSE: bse } },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (e) {
    return failure(
      e instanceof ZodError
        ? new AppError("INVALID_INPUT", "Check filter values and ranges.")
        : e
    )
  }
}
