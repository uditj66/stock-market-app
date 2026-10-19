import { NextRequest, NextResponse } from "next/server"
import { getHistoricalCandles, getIntradayCandles } from "@/lib/upstox"
import { UpstoxAPIError } from "@/lib/upstox/client"

/**
 * GET /api/upstox/historical
 *
 * Returns historical OHLC candle data for a single Upstox instrument.
 *
 * Query parameters:
 *   - symbol    (required) Upstox instrument key, e.g. NSE_EQ|INE002A01018
 *   - interval  (required) "1minute" | "30minute" | "day" | "week" | "month"
 *   - from      (required for non-intraday) Start date in YYYY-MM-DD format
 *   - to        (required for non-intraday) End date in YYYY-MM-DD format
 *   - intraday  (optional) "true" to fetch current-day intraday data
 *
 * Example (EOD data):
 *   GET /api/upstox/historical?symbol=NSE_EQ|INE002A01018&interval=day&from=2024-01-01&to=2024-12-31
 *
 * Example (intraday):
 *   GET /api/upstox/historical?symbol=NSE_EQ|INE002A01018&interval=30minute&intraday=true
 */
export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")
  const interval = req.nextUrl.searchParams.get("interval")
  const from = req.nextUrl.searchParams.get("from")
  const to = req.nextUrl.searchParams.get("to")
  const intraday = req.nextUrl.searchParams.get("intraday") === "true"

  if (!symbol || !interval) {
    return NextResponse.json(
      {
        error:
          "Missing required parameters: 'symbol' (Upstox instrument key) and 'interval' " +
          "(1minute | 30minute | day | week | month)",
      },
      { status: 400 }
    )
  }

  if (!intraday && (!from || !to)) {
    return NextResponse.json(
      {
        error:
          "Missing required 'from' and 'to' date parameters for historical data " +
          "(format: YYYY-MM-DD). Use intraday=true for current-day data.",
      },
      { status: 400 }
    )
  }

  try {
    let data

    if (intraday) {
      data = await getIntradayCandles(symbol, interval)
    } else {
      data = await getHistoricalCandles(symbol, interval, to!, from!)
    }

    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof UpstoxAPIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error("[/api/upstox/historical] Error:", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    )
  }
}
