import { describe, expect, it } from "vitest"
import { fixtureQuote } from "./fixtures"
import { mergeQuotes, quoteStatus } from "../lib/stox/quote-state"

describe("quote transport races", () => {
  it("fills missing metadata when a same-session REST request finishes after a newer tick", () => {
    const tick = {
      ...fixtureQuote(),
      asOf: "2026-10-26T04:01:00Z",
      receivedAt: "2026-10-26T04:01:00Z",
      price: 101,
      delivery: "live" as const,
    }
    const rest = {
      ...fixtureQuote(),
      asOf: "2026-10-26T04:00:59Z",
      receivedAt: "2026-10-26T04:01:02Z",
      lowerCircuit: 90,
      upperCircuit: 110,
      weekHigh: 120,
    }
    expect(
      mergeQuotes({ [tick.key]: tick }, { [tick.key]: rest })[tick.key]
    ).toMatchObject({
      price: 101,
      asOf: tick.asOf,
      delivery: "live",
      lowerCircuit: 90,
      upperCircuit: 110,
      weekHigh: 120,
    })
  })
  it("preserves REST-only metadata across partial live ticks in the same IST session", () => {
    const rest = {
      ...fixtureQuote(),
      asOf: "2026-10-26T04:00:00Z",
      lowerCircuit: 90,
      upperCircuit: 110,
      weekLow: 80,
      weekHigh: 120,
    }
    const tick = {
      ...fixtureQuote(),
      asOf: "2026-10-26T04:01:00Z",
      delivery: "live" as const,
    }
    expect(
      mergeQuotes({ [rest.key]: rest }, { [rest.key]: tick })[rest.key]
    ).toMatchObject({
      price: 100,
      lowerCircuit: 90,
      upperCircuit: 110,
      weekLow: 80,
      weekHigh: 120,
      delivery: "live",
    })
  })
  it("clears previous-session circuit limits while retaining the annual range", () => {
    const rest = {
      ...fixtureQuote(),
      asOf: "2026-10-26T18:29:00Z",
      lowerCircuit: 90,
      upperCircuit: 110,
      weekLow: 80,
      weekHigh: 120,
    }
    const tick = {
      ...fixtureQuote(),
      asOf: "2026-10-26T18:31:00Z",
      delivery: "live" as const,
    }
    expect(
      mergeQuotes({ [rest.key]: rest }, { [rest.key]: tick })[rest.key]
    ).toMatchObject({
      lowerCircuit: null,
      upperCircuit: null,
      weekLow: 80,
      weekHigh: 120,
    })
  })
  it("enriches equal-time live quotes from REST without changing their price or transport", () => {
    const tick = { ...fixtureQuote(), delivery: "live" as const }
    const rest = {
      ...tick,
      delivery: undefined,
      lowerCircuit: 90,
      upperCircuit: 110,
      weekHigh: 120,
    }
    expect(
      mergeQuotes({ [tick.key]: tick }, { [tick.key]: rest })[tick.key]
    ).toMatchObject({
      delivery: "live",
      lowerCircuit: 90,
      upperCircuit: 110,
      weekHigh: 120,
    })
  })
  it("retains the live marker across equal-timestamp REST refreshes", () => {
    const rest = fixtureQuote(),
      live = { ...rest, delivery: "live" as const }
    let quotes = mergeQuotes({}, { [rest.key]: live })
    for (let n = 1; n <= 3; n++) {
      quotes = mergeQuotes(quotes, {
        [rest.key]: {
          ...rest,
          receivedAt: new Date(
            Date.parse(rest.receivedAt) + n * 10000
          ).toISOString(),
        },
      })
      expect(quoteStatus(quotes[rest.key], "Live")).toBe("Live price")
    }
  })
  it("accepts newer prices and rejects older stream messages after a REST refresh", () => {
    const q = fixtureQuote(),
      newer = {
        ...q,
        price: 110,
        asOf: new Date(Date.parse(q.asOf) + 1000).toISOString(),
      }
    const quotes = mergeQuotes({ [q.key]: q }, { [q.key]: newer })
    expect(
      mergeQuotes(quotes, { [q.key]: { ...q, delivery: "live" } })[q.key]
    ).toEqual(newer)
  })
  it("prefers a live update when it arrives after equal-timestamp REST data", () => {
    const q = fixtureQuote()
    expect(
      mergeQuotes({ [q.key]: q }, { [q.key]: { ...q, delivery: "live" } })[
        q.key
      ].delivery
    ).toBe("live")
  })
  it("uses connection status instead of tick age and never advertises disconnected data as live", () => {
    const q = {
      ...fixtureQuote(),
      delivery: "live" as const,
      receivedAt: "2026-10-20T03:45:00Z",
    }
    expect(quoteStatus(q, "Live")).toBe("Live price")
    expect(quoteStatus(q, "Market closed")).toBe("Market closed")
    expect(quoteStatus(q, "Reconnecting")).toBe("Reconnecting")
    expect(quoteStatus(q, "Snapshot")).toBe("Latest quote")
    expect(quoteStatus(q, "Authentication required")).toBe("Latest quote")
  })
})
