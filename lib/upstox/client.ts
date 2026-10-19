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
 * Automatically retries once on 401 by invalidating the cached token.
 */
async function upstoxFetch<T>(
  path: string,
  params?: Record<string, string>
): Promise<T> {
  try {
    const query = params ? `?${new URLSearchParams(params)}` : ""
    return await provider(path + query)
  } catch (error) {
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
  const path = `/v2/historical-candle/${encodedKey}/${interval}/${toDate}/${fromDate}`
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
  const path = `/v2/historical-candle/intraday/${encodedKey}/${interval}`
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
