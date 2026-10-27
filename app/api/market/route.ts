import { INDEX_KEYS, type RankingResponse } from "@/lib/stox/catalogue"
import {
  resolveInstrument,
  instrumentsByKeys,
  searchMarket,
  screenMarket,
  coverage,
  fundamentals,
  quotes,
  historyResult,
  marketSession,
} from "@/lib/stox/market-server"
import { AppError, failure } from "@/lib/stox/server"
import { pageSchema, queryFilters } from "@/lib/stox/query"
import { ZodError } from "zod"
import {
  CHART_RANGES,
  CHART_INTERVALS,
  type ChartRange,
} from "@/lib/stox/chart-history"
import { after } from "next/server"
import { rankingStatus, rankingBundle } from "@/lib/stox/ranking-server"
import { isUniverse } from "@/lib/stox/universes"
import {
  discoveryNews,
  discoveryMtf,
  discoverySectors,
} from "@/lib/stox/discovery-server"
export const maxDuration = 60
export async function GET(request: Request) {
  const started = performance.now()
  try {
    const p = new URL(request.url).searchParams,
      type = p.get("type") ?? "quotes",
      page = pageSchema.parse(p.get("page") ?? 1)
    const generationId = p.get("generationId") ?? undefined
    if (
      generationId !== undefined &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        generationId
      )
    )
      throw new AppError("INVALID_INPUT", "Invalid market generation.")
    if (type === "ranking-status")
      return Response.json(await rankingStatus(), {
        headers: {
          "Cache-Control": "no-store",
          "Server-Timing": `ranking-status;dur=${(performance.now() - started).toFixed(1)}`,
        },
      })
    if (type === "rankings") {
      const universe = p.get("universe") ?? "nifty100",
        sort = p.get("sort") ?? "gainers"
      if (
        !isUniverse(universe) ||
        !["gainers", "losers", "volume"].includes(sort)
      )
        throw new AppError(
          "INVALID_INPUT",
          "Choose a valid ranking generation and stock group."
        )
      const latest = generationId ? undefined : await rankingStatus()
      const selected = generationId ?? latest?.generationId
      return Response.json(
        selected
          ? await rankingBundle(selected, universe, sort)
          : ({
              status: latest!,
              active: null,
              movers: null,
              etfs: null,
            } satisfies RankingResponse),
        {
          headers: {
            "Cache-Control": "no-store",
            "Server-Timing": `rankings;dur=${(performance.now() - started).toFixed(1)}`,
          },
        }
      )
    }
    if (["news", "mtf", "sectors"].includes(type)) {
      const result = await (type === "news"
        ? discoveryNews()
        : type === "mtf"
          ? discoveryMtf()
          : discoverySectors())
      return Response.json(result, { headers: { "Cache-Control": "no-store" } })
    }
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
    if (type === "screen") {
      const { pageSize, ...filters } = queryFilters(p)
      return Response.json(
        await screenMarket(filters, page, pageSize ?? 20, generationId),
        { headers: { "Cache-Control": "no-store" } }
      )
    }
    if (type === "coverage") return Response.json({ data: await coverage() })
    if (type === "instrument") {
      const i = await resolveInstrument(p.get("key") ?? "")
      if (!i)
        throw new AppError("NOT_FOUND", "This listing was not found.", 404)
      return Response.json({
        data: i,
        fundamentals:
          p.get("metadataOnly") === "true"
            ? undefined
            : i.isin
              ? await fundamentals(i.isin)
              : null,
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
      const result = await historyResult(
        key,
        range,
        format,
        range === "1D"
          ? interval
          : CHART_INTERVALS[range as ChartRange].interval,
        (task) => after(task),
        p.get("prefetch") === "true"
      )
      return Response.json(result, {
        headers: {
          "Cache-Control": "no-store",
          "Server-Timing": `history;dur=${(performance.now() - started).toFixed(1)}`,
          "X-Chart-Cache": result.cacheState,
        },
      })
    }
    if (type !== "quotes")
      throw new AppError("INVALID_INPUT", "Unknown market request.")
    const listed = await instrumentsByKeys(keys)
    const [data, nse, bse] = await Promise.all([
      quotes(listed.map((i) => i.key)),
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
