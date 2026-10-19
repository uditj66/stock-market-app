import { NextRequest, NextResponse } from "next/server"
import { getLTP } from "@/lib/upstox"
import { UpstoxAPIError } from "@/lib/upstox/client"

/**
 * GET /api/upstox/ltp?symbols=NSE_EQ|INE002A01018,NSE_INDEX|Nifty 50
 *
 * Returns the Last Traded Price for up to 500 Upstox instrument keys.
 * Instrument keys use the format: EXCHANGE_SEGMENT|ISIN or EXCHANGE_INDEX|Name
 *
 * Example: GET /api/upstox/ltp?symbols=NSE_EQ|INE002A01018,NSE_INDEX|Nifty 50
 */
export async function GET(req: NextRequest) {
  const symbols = req.nextUrl.searchParams.get("symbols")

  if (!symbols) {
    return NextResponse.json(
      {
        error:
          "Missing required 'symbols' query parameter. " +
          "Provide comma-separated Upstox instrument keys, e.g. NSE_EQ|INE002A01018,NSE_INDEX|Nifty 50",
      },
      { status: 400 }
    )
  }

  try {
    const instrumentKeys = symbols.split(",").map((s) => s.trim())
    const data = await getLTP(instrumentKeys)
    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof UpstoxAPIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error("[/api/upstox/ltp] Error:", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    )
  }
}
