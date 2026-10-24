import { describe, expect, it } from "vitest"
import { shellStatus } from "../lib/stox/shell-status"
import { fixtureQuote, listing } from "./fixtures"

const now = Date.parse("2026-10-23T05:00:00Z")
const asOf = new Date(now).toISOString()
const open = {
  NSE: { status: "NORMAL_OPEN", asOf },
  BSE: { status: "NORMAL_OPEN", asOf },
}
const quote = {
  ...fixtureQuote(listing.key),
  asOf,
  receivedAt: asOf,
  delivery: "live" as const,
}
describe("shell market status", () => {
  it("requires a current verified quote and an open exchange to say Live", () => {
    expect(shellStatus({ [listing.key]: quote }, open, "Live", now).label).toBe(
      "Live"
    )
    expect(shellStatus({}, open, "Live", now).label).toBe("Snapshot")
    expect(
      shellStatus(
        { [listing.key]: { ...quote, cached: true } },
        open,
        "Live",
        now
      ).label
    ).toBe("Snapshot")
    expect(
      shellStatus(
        { [listing.key]: { ...quote, verifiedTime: false } },
        open,
        "Live",
        now
      ).label
    ).toBe("Snapshot")
    expect(
      shellStatus({ [listing.key]: quote }, open, "Live", now + 61000).label
    ).toBe("Snapshot")
  })
  it("uses closed exchange observations even if a feed still says Live", () => {
    const closed = {
      NSE: { status: "CLOSED", asOf },
      BSE: { status: "NORMAL_CLOSE", asOf },
    }
    expect(
      shellStatus({ [listing.key]: quote }, closed, "Live", now).label
    ).toBe("Market closed")
  })
  it("keeps internal feed errors out of the chip and retains timestamps", () => {
    const result = shellStatus(
      { [listing.key]: quote },
      {},
      "Provider authentication required",
      now
    )
    expect(result.label).toBe("Snapshot")
    expect(result.observedAt).toBe(asOf)
    expect(result.receivedAt).toBe(asOf)
  })
})
