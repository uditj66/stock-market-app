import { describe, expect, it } from "vitest"
import {
  formatInstrumentValue,
  formatMarketValue,
  formatMarketChange,
} from "../lib/stox/market-format"

describe("market value formatting", () => {
  it("formats index levels in points with Indian grouping and two decimals", () => {
    expect(formatInstrumentValue(22811.35, "index")).toBe("22,811.35")
    expect(formatMarketValue(123456.7, "index")).toBe("1,23,456.70")
    expect(formatMarketValue(0, "index")).toBe("0.00")
    expect(formatMarketChange(-77.6, "index")).toBe("−77.60")
    expect(formatMarketChange(77.6, "index")).toBe("+77.60")
    expect(formatMarketChange(0, "index")).toBe("+0.00")
  })
  it.each([null, undefined, NaN, Infinity])(
    "preserves unavailable values: %s",
    (value) => {
      expect(formatMarketValue(value, "index")).toBe("—")
      expect(formatMarketValue(value)).toBe("—")
      expect(formatMarketChange(value, "index")).toBe("—")
    }
  )
  it("keeps stock and ETF prices in rupees", () => {
    expect(formatInstrumentValue(100, "equity")).toBe("₹100.00")
    expect(formatInstrumentValue(100, "etf")).toBe("₹100.00")
    expect(formatMarketValue(100)).toBe("₹100.00")
    expect(formatMarketChange(-2)).toBe("−₹2.00")
  })
})
