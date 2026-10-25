import { describe, expect, it } from "vitest"
import { applyWatchlist, reconcileAccount } from "../lib/stox/account-state"
import { emptyAccount } from "./fixtures"

describe("account response reconciliation", () => {
  it("keeps concurrent watchlist intentions visible over a late account read", () => {
    const pending = new Map([
      ["NSE_EQ|A", true],
      ["NSE_EQ|B", false],
    ])
    const stale = { ...emptyAccount(), revision: 1, watchlist: ["NSE_EQ|B"] }
    expect(reconcileAccount(null, stale, pending).watchlist).toEqual([
      "NSE_EQ|A",
    ])
    pending.delete("NSE_EQ|A")
    expect(
      applyWatchlist({ ...stale, watchlist: ["NSE_EQ|A", "NSE_EQ|B"] }, pending)
        .watchlist
    ).toEqual(["NSE_EQ|A"])
  })
  it("cannot regress balances or watchlists after a newer confirmed mutation", () => {
    const current = {
      ...emptyAccount(),
      revision: 5,
      cashPaise: 9000000,
      watchlist: ["NSE_EQ|A"],
    }
    const stale = { ...emptyAccount(), revision: 4 }
    expect(reconcileAccount(current, stale, new Map())).toEqual(current)
    expect(
      reconcileAccount(
        current,
        { ...current, revision: 6 },
        new Map([["NSE_EQ|B", true]])
      ).watchlist
    ).toEqual(["NSE_EQ|A", "NSE_EQ|B"])
  })
})
