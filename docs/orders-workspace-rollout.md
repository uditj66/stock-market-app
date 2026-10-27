# Orders workspace

Orders opens at `/activity` with pending orders and a selection panel. `/activity?view=all` shows date-grouped history. `order=<uuid>` selects an order in either view and remains compatible with notification links. Below 1280px, details and actions use a Sheet.

History joins persisted orders and trades by ID, then includes unmatched legacy trades once. Placement dates and inclusive date filters use Asia/Kolkata. Filter categories combine with AND, choices within a category with OR. Results load 50 at a time. URL parameters are `view`, `order`, `q`, repeated `product`, `type`, `company`, `status`, `side`, and `from`/`to` dates in YYYY-MM-DD format. Company values are instrument keys; status values are the persisted open/filled/cancelled/rejected states.

## Market conversion

`POST /api/account` accepts `{ action: "convertToMarket", id, requestId, expectedVersion }`. The server authenticates the user, checks an existing receipt before fetching quotes, validates ownership/version/listing eligibility, obtains a regular-session observation and a fresh server quote, and invokes `convert_paper_order_to_market`.

The RPC locks the account and order in the same order as matching/cancellation. It excludes the converted order from other reservations, executes the existing trade function, and changes the same order to filled/market in one transaction. Failures leave the limit unchanged. Original submission fields and conversion receipts preserve retries. Modified and executed notifications use existing transactional triggers and deduplication.

Migration `20261027132734_paper_market_conversion.sql` is applied to the Stock Market app Supabase project. Hosted checks confirmed receipt RLS, server-only RPC grants, and original-submission replay. A synthetic transaction verified conversion, receipt replay with no quote, original placement replay, one trade/one executed event, and reservation release; it was rolled back completely.

## Verification and release

- Validation completed: the full 261-test suite passed; two additional safeguard cases passed in a 47-test focused rerun. All 20 targeted desktop/mobile browser scenarios passed across corrected runs. Final lint, TypeScript, and production build passed.
- Unit/database/API regression suite, TypeScript, ESLint, production build, and desktop/mobile Playwright checks are the release checks.
- Responsive evidence covers open orders and history in dark/light at 360, 768, 1280, and 1920px. Screenshots are in `docs/ui-polish/orders-workspace/`.
- Browser fixtures cover filters, pagination, URL restoration, Calendar, focus return, modification, notification links, partial bulk-cancel failures, and conversion failure/retry.
- The schema is deployed; the UI/API changes remain in this working tree until deployed. No matcher deployment or new credentials are required.
- Open-session behavior against live provider quotes remains a separate market-hours check. Off-hours synthetic/database and browser-fixture checks do not establish live-market latency.
- Leave the additive migration installed if rolling back the UI. Existing limit modification/cancellation and the matcher remain compatible.

The Supabase advisory check reports the intentional server-only receipts table as RLS-enabled with no client policy, matching the existing modifications table. The pre-existing leaked-password-protection setting was not changed.
