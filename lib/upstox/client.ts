import "server-only"
import { AppError, provider } from "@/lib/stox/server"
import type {
  UpstoxLTPResponse,
  UpstoxOHLCResponse,
  UpstoxFullQuoteResponse,
  UpstoxHistoricalResponse,
  UpstoxUserResponse,
} from "./config"

export class UpstoxAPIError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
    this.name = "UpstoxAPIError"
  }
}

/**
 * Internal fetch wrapper that attaches Upstox auth headers.
 * Uses the same validated provider transport and shared budget as the app.
 */
async function upstoxFetch<T>(
  path: string,
  params?: Record<string, string>
): Promise<T> {
  try {
    if (params?.instrument_key) {
      const keys = params.instrument_key.split(",")
      if (
        keys.length > 500 ||
        keys.some((key) => !/^(NSE|BSE)_(EQ|INDEX)\|[^|\r\n]{1,120}$/.test(key))
      )
        throw new UpstoxAPIError(
          400,
          "Choose at most 500 supported instrument keys."
        )
    }
    const keys = params?.instrument_key?.split(",")
    if (keys && keys.length > 100) {
      let first: Record<string, unknown> | undefined
      const data: Record<string, unknown> = {}
      for (let offset = 0; offset < keys.length; offset += 100) {
        const result = await provider(
          `${path}?${new URLSearchParams({ ...params, instrument_key: keys.slice(offset, offset + 100).join(",") })}`
        )
        first ??= result
        Object.assign(data, result.data ?? {})
      }
      return { ...first, data } as T
    }
    const query = params ? `?${new URLSearchParams(params)}` : ""
    return await provider(path + query)
  } catch (error) {
    if (error instanceof UpstoxAPIError) throw error
    if (error instanceof AppError)
      throw new UpstoxAPIError(error.status, error.message)
    throw new UpstoxAPIError(502, "Market data is temporarily unavailable.")
  }
}
// ── Market Quote Endpoints ───────────────────────────────────

/**
 * Get Last Traded Price (LTP) for up to 500 instruments.
 *
 * @param instrumentKeys - Upstox instrument_key values, e.g.
 *   ["NSE_EQ|INE002A01018", "NSE_INDEX|Nifty 50"]
 *
 * Endpoint: GET /v2/market-quote/ltp
 * Docs: https://upstox.com/developer/api-documentation/ltp
 */
export async function getLTP(
  instrumentKeys: string[]
): Promise<UpstoxLTPResponse> {
  return upstoxFetch<UpstoxLTPResponse>("/v2/market-quote/ltp", {
    instrument_key: instrumentKeys.join(","),
  })
}

/**
 * Get OHLC (open, high, low, close) quotes for up to 500 instruments.
 *
 * @param instrumentKeys - Upstox instrument_key values
 * @param interval - Quote interval: "1d" for daily snapshot (default),
 *   other values: "1w", "1month"
 *
 * Endpoint: GET /v2/market-quote/ohlc
 * Docs: https://upstox.com/developer/api-documentation/get-market-quote-ohlc
 */
export async function getOHLC(
  instrumentKeys: string[],
  interval = "1d"
): Promise<UpstoxOHLCResponse> {
  return upstoxFetch<UpstoxOHLCResponse>("/v2/market-quote/ohlc", {
    instrument_key: instrumentKeys.join(","),
    interval,
  })
}

/**
 * Get full market quotes for up to 500 instruments.
 * Includes OHLC, depth, volumes, circuit limits, 52-week range, and OI.
 *
 * @param instrumentKeys - Upstox instrument_key values
 *
 * Endpoint: GET /v2/market-quote/quotes
 * Docs: https://upstox.com/developer/api-documentation/get-full-market-quote
 */
export async function getFullQuote(
  instrumentKeys: string[]
): Promise<UpstoxFullQuoteResponse> {
  return upstoxFetch<UpstoxFullQuoteResponse>("/v2/market-quote/quotes", {
    instrument_key: instrumentKeys.join(","),
  })
}

// ── Historical Data ──────────────────────────────────────────

/**
 * Fetch historical OHLC candle data for a single instrument.
 *
 * @param instrumentKey - e.g. "NSE_EQ|INE002A01018"
 * @param interval      - "1minute" | "30minute" | "day" | "week" | "month"
 * @param toDate        - End date in "YYYY-MM-DD" format
 * @param fromDate      - Start date in "YYYY-MM-DD" format
 *
 * Endpoint: GET /v2/historical-candle/{instrument_key}/{interval}/{to_date}/{from_date}
 * Docs: https://upstox.com/developer/api-documentation/historical-data
 *
 * Note: For intraday data use /v2/historical-candle/intraday/{instrument_key}/{interval}
 */
export async function getHistoricalCandles(
  instrumentKey: string,
  interval: string,
  toDate: string,
  fromDate: string
): Promise<UpstoxHistoricalResponse> {
  // Upstox uses path params, not query params for this endpoint
  const encodedKey = encodeURIComponent(instrumentKey)
  if (
    !/^(NSE|BSE)_(EQ|INDEX)\|[^|\r\n]{1,120}$/.test(instrumentKey) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(toDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) ||
    !Number.isFinite(Date.parse(toDate)) ||
    !Number.isFinite(Date.parse(fromDate)) ||
    fromDate > toDate
  )
    throw new UpstoxAPIError(400, "Choose valid chart dates and instrument.")
  const mapping: Record<string, [string, number]> = {
    "1minute": ["minutes", 1],
    "30minute": ["minutes", 30],
    day: ["days", 1],
    week: ["weeks", 1],
    month: ["months", 1],
  }
  if (!mapping[interval])
    throw new UpstoxAPIError(400, "Invalid candle interval.")
  const [unit, count] = mapping[interval]
  const path = `/v3/historical-candle/${encodedKey}/${unit}/${count}/${toDate}/${fromDate}`
  return upstoxFetch<UpstoxHistoricalResponse>(path)
}

/**
 * Fetch intraday OHLC candle data for a single instrument (current day).
 *
 * @param instrumentKey - e.g. "NSE_EQ|INE002A01018"
 * @param interval      - "1minute" | "30minute"
 *
 * Endpoint: GET /v2/historical-candle/intraday/{instrument_key}/{interval}
 */
export async function getIntradayCandles(
  instrumentKey: string,
  interval: string
): Promise<UpstoxHistoricalResponse> {
  const encodedKey = encodeURIComponent(instrumentKey)
  if (
    !/^(NSE|BSE)_(EQ|INDEX)\|[^|\r\n]{1,120}$/.test(instrumentKey) ||
    !["1minute", "30minute"].includes(interval)
  )
    throw new UpstoxAPIError(400, "Invalid intraday instrument or interval.")
  const path = `/v3/historical-candle/intraday/${encodedKey}/minutes/${interval === "1minute" ? 1 : 30}`
  return upstoxFetch<UpstoxHistoricalResponse>(path)
}

// ── User ─────────────────────────────────────────────────────

/**
 * Get the authenticated user's profile and account details.
 *
 * Endpoint: GET /v2/user/profile
 * Docs: https://upstox.com/developer/api-documentation/user
 */
export async function getUserProfile(): Promise<UpstoxUserResponse> {
  return upstoxFetch<UpstoxUserResponse>("/v2/user/profile")
}
