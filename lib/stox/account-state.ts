import type { Account } from "./domain"

export function applyWatchlist(
  account: Account,
  changes: ReadonlyMap<string, boolean>
): Account {
  const keys = new Set(account.watchlist)
  for (const [key, saved] of changes) {
    if (saved) keys.add(key)
    else keys.delete(key)
  }
  return { ...account, watchlist: [...keys] }
}

/** All account responses share a database revision; late reads cannot undo commits. */
export function reconcileAccount(
  current: Account | null,
  incoming: Account,
  changes: ReadonlyMap<string, boolean>
): Account {
  const newest =
    current && (current.revision ?? 0) > (incoming.revision ?? 0)
      ? current
      : incoming
  return applyWatchlist(newest, changes)
}
