import { NextRequest, NextResponse } from "next/server"
import { getOHLC } from "@/lib/upstox"
import { UpstoxAPIError } from "@/lib/upstox/client"

/**
 * GET /api/upstox/ohlc?symbols=NSE_EQ|INE002A01018,NSE_INDEX|Nifty 50&interval=1d
 *
 * Returns the OHLC (open, high, low, close) quote snapshot for up to 500
 * Upstox instrument keys.
 *
 * Query parameters:
 *   - symbols   (required) Comma-separated Upstox instrument keys
 *   - interval  (optional) "1d" (default), "1w", "1month"
 */
export async function GET(req: NextRequest) {
  const symbols = req.nextUrl.searchParams.get("symbols")
  const interval = req.nextUrl.searchParams.get("interval") ?? "1d"

  if (!symbols) {
    return NextResponse.json(
      {
        error:
          "Missing required 'symbols' query parameter. " +
          "Provide comma-separated Upstox instrument keys, e.g. NSE_EQ|INE002A01018",
      },
      { status: 400 }
    )
  }

  try {
    const instrumentKeys = symbols.split(",").map((s) => s.trim())
    const data = await getOHLC(instrumentKeys, interval)
    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof UpstoxAPIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error("[/api/upstox/ohlc] Error:", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    )
  }
}
