import { NextRequest, NextResponse } from "next/server"
import { getFullQuote } from "@/lib/upstox"
import { UpstoxAPIError } from "@/lib/upstox/client"

/**
 * GET /api/upstox/quote?symbols=NSE_EQ|INE002A01018
 *
 * Returns full live market quotes for up to 500 instruments.
 * Includes OHLC, market depth, volumes, circuit limits, 52-week range, and OI.
 *
 * Query parameters:
 *   - symbols (required) Comma-separated Upstox instrument keys
 *
 * Example: GET /api/upstox/quote?symbols=NSE_EQ|INE002A01018,NSE_EQ|INE467B01029
 */
export async function GET(req: NextRequest) {
  const symbols = req.nextUrl.searchParams.get("symbols")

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
    const data = await getFullQuote(instrumentKeys)
    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof UpstoxAPIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error("[/api/upstox/quote] Error:", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    )
  }
}
