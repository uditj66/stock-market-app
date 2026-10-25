# Paper-investing model

Each account begins with ₹1,00,000 virtual cash. Active supported equities and ETFs with lot size one can be bought and sold in positive whole-share quantities. Indices are for research only. There are no deposits, leverage, short selling, fees, slippage, dividends, splits, or other corporate-action adjustments in this release.

Connected orders require Upstox to report the selected listing's regular exchange session as open. A fresh server-side quote is mandatory. The browser cannot supply the execution price. A quote must have been received within 15 seconds and carry a provider observation no older than 60 seconds; PostgreSQL checks observation freshness again inside the transaction. An unavailable session or stale quote fails closed.

Market orders execute at the latest verified server quote. Limit buys execute at the limit or lower, and limit sells at the limit or higher. A qualifying limit fills immediately; otherwise it remains open until filled or cancelled, including across closed sessions and service restarts. New orders still require an open regular session. This is a whole-quantity, last-traded-price simulation without order-book liquidity or partial fills. An observed price is not a promise that a real exchange would fill that quantity.

An open buy reserves quantity multiplied by limit price. An open sell reserves shares in that exchange-specific holding. Every order checks unreserved cash or shares. Reservations are released atomically on filling, cancellation, or rejection. Total cash remains in the account balance while reserved: `availableCashPaise = cashPaise - reservedCashPaise`. Reserved cash is included in portfolio valuation. Cancelling an already filled order returns its filled state and does not undo the trade.

The feed service discovers durable pending orders every second and gives their instruments subscription priority. It matches fresh live ticks independently of browser connections, with bounded, rotating REST fallback under the shared provider budget. It never reconstructs fills from historical candle ranges or prices observed before a pending order was created. During outages, orders stay open and reserved; fresh observations after recovery determine subsequent fills. The Orders page reports stale service health, degraded matching, and closed sessions.

Amounts are PostgreSQL `numeric` values rounded to two decimal places. Holdings carry remaining total purchase cost. Buying adds quantity and cost. Selling removes a proportional share of total cost, rounded to paise; selling the entire position removes its entire remaining cost. Realised profit is sale proceeds minus allocated purchase cost.

- Invested cost: sum of the remaining costs of current positions.
- Holdings value: shares multiplied by the latest available price.
- Unrealised profit: holdings value minus remaining cost.
- Total value: holdings value plus total cash, including reserved cash.
- Total return: `(total value - initial capital) / initial capital × 100`.
- Allocation: each holding's market value, and cash, as a percentage of total value.
- Strongest/weakest holdings: ranked by unrealised percentage return on remaining cost.

If any holding lacks a price, total valuation, return, and allocation are incomplete. A missing value is never converted into a zero-price asset. Historical portfolio values are actual snapshots collected when the connected account is loaded, at most once every five minutes. The app does not invent historical account performance.

Exchange positions remain separate even when the ISIN matches. Suspended listings cannot be traded. Inactive listings cannot receive new buys; an existing position may be sold only when exchange, lot-size and fresh-quote checks still pass. There is no sample account or sample-price fallback.
