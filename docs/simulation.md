# Paper-investing model

Each account begins with ₹1,00,000 virtual cash. Active supported equities and ETFs with lot size one can be bought and sold in positive whole-share quantities. Indices are for research only. There are no deposits, leverage, short selling, fees, slippage, dividends, splits, or other corporate-action adjustments in this release.

Connected orders require Upstox to report the selected listing's regular exchange session as open. A fresh server-side quote is mandatory. The browser cannot supply the execution price. A quote must have been received within 15 seconds and carry a provider observation no older than 60 seconds; PostgreSQL checks observation freshness again inside the transaction. An unavailable session or stale quote fails closed.

Amounts are PostgreSQL `numeric` values rounded to two decimal places. Holdings carry remaining total purchase cost. Buying adds quantity and cost. Selling removes a proportional share of total cost, rounded to paise; selling the entire position removes its entire remaining cost. Realised profit is sale proceeds minus allocated purchase cost.

- Invested cost: sum of the remaining costs of current positions.
- Holdings value: shares multiplied by the latest available price.
- Unrealised profit: holdings value minus remaining cost.
- Total value: holdings value plus available cash.
- Total return: `(total value - initial capital) / initial capital × 100`.
- Allocation: each holding's market value, and cash, as a percentage of total value.
- Strongest/weakest holdings: ranked by unrealised percentage return on remaining cost.

If any holding lacks a price, total valuation, return, and allocation are incomplete. A missing value is never converted into a zero-price asset. Historical portfolio values are actual snapshots collected when the connected account is loaded, at most once every five minutes. The app does not invent historical account performance.

Exchange positions remain separate even when the ISIN matches. Suspended listings cannot be traded. Inactive listings cannot receive new buys; an existing position may be sold only when exchange, lot-size and fresh-quote checks still pass. There is no sample account or sample-price fallback.
