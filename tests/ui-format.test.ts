import { describe, expect, it } from "vitest"
import {
  changeDirection,
  displayName,
  formatCurrency,
  formatChange,
  formatPercent,
  formatVolume,
  symbolInitials,
} from "../lib/stox/format"

describe("shared UI formatting", () => {
  it("uses Indian grouping, two price decimals, and directional changes", () => {
    expect(formatCurrency(123456.7)).toBe("₹1,23,456.70")
    expect(formatCurrency(-37.3)).toBe("-₹37.30")
    expect(formatChange(37.3, 3.3)).toBe("+₹37.30 (3.30%)")
    expect(formatChange(-37.3, -3.3)).toBe("-₹37.30 (3.30%)")
    expect(formatVolume(123456)).toBe("1,23,456")
  })
  it.each([0, -0, 0.001, -0.001, -0.00495])(
    "renders rounded zero without a gain sign: %s",
    (value) => {
      expect(changeDirection(value)).toBe("neutral")
      expect(formatPercent(value)).toBe("0.00%")
      expect(formatCurrency(value)).toBe("₹0.00")
      expect(formatChange(value)).toBe("₹0.00")
    }
  )
  it.each([null, undefined, NaN, Infinity])(
    "preserves unavailable values: %s",
    (value) => {
      expect(formatCurrency(value)).toBe("—")
      expect(formatChange(value)).toBe("—")
      expect(formatPercent(value)).toBe("—")
      expect(formatVolume(value)).toBe("—")
    }
  )
  it("cleans names, keeps complete brackets and financial acronyms", () => {
    expect(displayName("3C IT SOLUTIONS AND TELECOMS (")).toBe(
      "3C IT Solutions and Telecoms"
    )
    expect(displayName("INFOSYS LIMITED")).toBe("Infosys Ltd")
    expect(displayName("HDFC BANK LTD.")).toBe("HDFC Bank Ltd")
    expect(displayName("ABC INDUSTRIES (INDIA) LIMITED")).toBe(
      "Abc Industries (India) Ltd"
    )
    expect(displayName("  ")).toBe("Not available")
    expect(symbolInitials("20MICRONS")).toBe("MI")
    expect(formatVolume(0)).toBe("—")
  })
})
