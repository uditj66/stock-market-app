import { describe, expect, it } from "vitest"
import { sortWatchlist } from "../lib/stox/watchlist"
import { listing, bseListing, fixtureQuote } from "./fixtures"

const instruments = { [listing.key]: listing, [bseListing.key]: bseListing }
describe("watchlist presentation sorting", () => {
  it("keeps exchange-specific keys and stored order unchanged", () => {
    const keys = [listing.key, bseListing.key]
    const copy = [...keys]
    const sorted = sortWatchlist(keys, "name", instruments, {})
    expect(sorted).toEqual([bseListing.key, listing.key])
    expect(keys).toEqual(copy)
  })
  it("sorts missing values after zero and negative values", () => {
    const keys = ["missing", listing.key, bseListing.key]
    const quotes = {
      [listing.key]: { ...fixtureQuote(), price: 0, changePct: 0 },
      [bseListing.key]: {
        ...fixtureQuote(bseListing.key),
        price: -1,
        changePct: -2,
      },
    }
    expect(sortWatchlist(keys, "price", instruments, quotes)).toEqual([
      listing.key,
      bseListing.key,
      "missing",
    ])
    expect(sortWatchlist(keys, "change", instruments, quotes)).toEqual([
      listing.key,
      bseListing.key,
      "missing",
    ])
  })
  it("uses numeric descending order and deterministic name/key ties", () => {
    const quotes = {
      [listing.key]: { ...fixtureQuote(), price: 200 },
      [bseListing.key]: fixtureQuote(bseListing.key),
    }
    expect(
      sortWatchlist([bseListing.key, listing.key], "price", instruments, quotes)
    ).toEqual([listing.key, bseListing.key])
    expect(
      sortWatchlist(
        [listing.key, bseListing.key],
        "change",
        instruments,
        quotes
      )
    ).toEqual([bseListing.key, listing.key])
  })
  it("retains unknown saved instruments and treats nonfinite prices as missing", () => {
    const quotes = { [listing.key]: { ...fixtureQuote(), price: NaN } }
    expect(
      sortWatchlist(["unknown", listing.key], "price", instruments, quotes)
    ).toEqual([listing.key, "unknown"])
  })
})
