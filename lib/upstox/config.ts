// Upstox Developer API — Configuration & Type Definitions
// Docs: https://upstox.com/developer/api-documentation/api-overview

export const UPSTOX_BASE_URL = "https://api.upstox.com"
export const UPSTOX_API_VERSION = "v2"

// ── Default Watchlist (Upstox instrument_key format) ────────
// Format: EXCHANGE|ISIN  or  EXCHANGE_SEGMENT|symbol
export const DEFAULT_WATCHLIST = [
  "NSE_INDEX|Nifty 50",
  "BSE_INDEX|SENSEX",
  "NSE_EQ|INE002A01018", // Reliance Industries
  "NSE_EQ|INE467B01029", // TCS
  "NSE_EQ|INE009A01021", // Infosys
  "NSE_EQ|INE040A01034", // HDFC Bank
  "NSE_EQ|INE090A01021", // ICICI Bank
  "NSE_EQ|INE397D01024", // Bharti Airtel
  "NSE_EQ|INE154A01025", // ITC
  "NSE_EQ|INE062A01020", // SBI
  "NSE_EQ|INE075A01022", // Wipro
  "NSE_EQ|INE018A01030", // L&T
] as const

// ── Display names mapping ────────────────────────────────────
export const SYMBOL_DISPLAY_NAMES: Record<string, string> = {
  "NSE_INDEX|Nifty 50": "Nifty 50",
  "BSE_INDEX|SENSEX": "Sensex",
  "NSE_EQ|INE002A01018": "Reliance Industries",
  "NSE_EQ|INE467B01029": "Tata Consultancy Services",
  "NSE_EQ|INE009A01021": "Infosys",
  "NSE_EQ|INE040A01034": "HDFC Bank",
  "NSE_EQ|INE090A01021": "ICICI Bank",
  "NSE_EQ|INE397D01024": "Bharti Airtel",
  "NSE_EQ|INE154A01025": "ITC Limited",
  "NSE_EQ|INE062A01020": "State Bank of India",
  "NSE_EQ|INE075A01022": "Wipro",
  "NSE_EQ|INE018A01030": "Larsen & Toubro",
}

// ── Auth Types ───────────────────────────────────────────────
export interface UpstoxTokenResponse {
  access_token: string
  token_type: string
  user_type: string
  email: string
  user_name: string
  broker: string
  exchanges: string[]
  products: string[]
  order_types: string[]
}

// ── LTP Response Types ───────────────────────────────────────
export interface UpstoxLTPData {
  instrument_token: string
  last_price: number
}

export interface UpstoxLTPResponse {
  status: string
  data: Record<string, UpstoxLTPData>
}

// ── OHLC Response Types ──────────────────────────────────────
export interface UpstoxOHLCData {
  instrument_token: string
  last_price: number
  ohlc: {
    open: number
    high: number
    low: number
    close: number
  }
}

export interface UpstoxOHLCResponse {
  status: string
  data: Record<string, UpstoxOHLCData>
}

// ── Full Quote Response Types ────────────────────────────────
export interface UpstoxDepthEntry {
  price: number
  quantity: number
  orders: number
}

export interface UpstoxFullQuoteData {
  instrument_token: string
  timestamp: string
  last_price: number
  last_quantity: number
  average_price?: number | null
  volume?: number | null
  buy_quantity?: number | null
  sell_quantity?: number | null
  ohlc: {
    open: number
    high: number
    low: number
    close: number
  }
  net_change: number
  lower_circuit_limit?: number | null
  upper_circuit_limit?: number | null
  last_trade_time: string
  oi?: number | null
  oi_day_high: number
  oi_day_low: number
  week_52_high?: number | null
  week_52_low?: number | null
  depth?: {
    buy: UpstoxDepthEntry[]
    sell: UpstoxDepthEntry[]
  } | null
}

export interface UpstoxFullQuoteResponse {
  status: string
  data: Record<string, UpstoxFullQuoteData>
}

// ── Historical Candle Types ──────────────────────────────────
// Each candle: [timestamp, open, high, low, close, volume, oi]
export type UpstoxCandle = [
  string,
  number,
  number,
  number,
  number,
  number,
  number,
]

export interface UpstoxHistoricalResponse {
  status: string
  data: {
    candles: UpstoxCandle[]
  }
}

// ── User Profile Types ───────────────────────────────────────
export interface UpstoxUserData {
  email: string
  exchanges: string[]
  products: string[]
  broker: string
  user_id: string
  user_name: string
  user_type: string
  poa: boolean
  is_active: boolean
}

export interface UpstoxUserResponse {
  status: string
  data: UpstoxUserData
}
