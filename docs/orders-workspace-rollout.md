# Orders workspace

Orders opens at `/activity` with pending orders and a local action panel. `/activity/all` shows date-grouped history, and `/activity/<uuid>` shows a dedicated order details page. Legacy `?view=all` and `?order=<uuid>` links redirect to these routes, with order selection taking precedence. Notification links point directly to the details route. Below 1280px, list actions use a Sheet; the details page stacks its summary and timeline.

History joins persisted orders and trades by ID, then includes unmatched legacy trades once. Placement dates and inclusive date filters use Asia/Kolkata. Filter categories combine with AND, choices within a category with OR. Results load 50 at a time. URL parameters are `q`, repeated `product`, `type`, `company`, `status`, `side`, and `from`/`to` dates in YYYY-MM-DD format. Company values are instrument keys; status values are the persisted open/filled/cancelled/rejected states. Account-scoped session storage preserves the originating list URL, loaded count, selected row and vertical scroll for return navigation.

Date-group tables share fixed 30/17/11/8/13/11/10% columns and an 880px minimum width. Company links use the theme foreground. The Orders search uses one outer focus ring. Row clicks navigate, while checkboxes and action controls stay local. Three-dot menus support hover (100ms open/150ms close), click/tap and keyboard access. Selected open orders reveal a cancellation footer.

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
