# Screen and state matrix

24 October 2026. N/A means the screen has no corresponding operation; passive navigation, loading and filtering intentionally do not produce success toasts.

| Screen | Loading | Empty / guest | Error and recovery | Success | Stale / unavailable |
| --- | --- | --- | --- | --- | --- |
| Explore | List and index skeletons | Filtered list: reset filters | Market error: Retry, retain cached results | Existing save toast; navigation N/A | Shared muted timestamp and details tooltip; neutral missing cells |
| Stock / index | Research geometry and existing chart loading | Empty history: chart icon and Retry; unavailable instrument: recovery link | Chart and instrument retries; existing data retained on refresh failure | Existing bookmark and paper-order notifications; index order N/A | Unit-aware values; freshness details; trading-blocking warnings remain visible |
| Screener | Table-shaped skeleton | No matching listings: icon and Clear all | Existing query retry and inline range validation | Approved inline copy feedback; save notifications | Neutral missing ratios, header availability explanations |
| Watchlist | Auth bootstrap, then watchlist skeleton | Signed-out: Sign in; empty: Explore stocks; inline search remains | Independent account Retry; search Retry; mutation failure feedback | Existing single removal Undo and explicit save notifications | Existing quote freshness and unavailable-price guards |
| Portfolio | Auth bootstrap, then summary/chart/holdings skeleton | Signed-out: Sign in; empty holdings: Explore stocks; <2 chart observations retain compact geometry | Account Retry; background failure preserves summary and holdings | N/A: this screen has no mutation | Cash-inclusive total policy preserved; complete-prices allocation rule; timestamp details |
| Orders | Auth bootstrap, then orders skeleton | Signed-out: Sign in; no trades: icon and Explore stocks | Account Retry, retained recorded orders | N/A: read-only history; order success belongs to order form | Recorded executions do not become stale market quotes |
| Authentication | Auth observation distinguished from account loading; form submission pending state | N/A: forms are the primary content | Existing inline auth errors, resubmit | Sign-in/reset/update/sign-up notifications; persistent email instructions retained | N/A: no market values |
| Settings | Auth bootstrap skeleton | Signed-out account explanation and sign-in link | Sign-out failure retains accurate state and Retry | Appearance change and existing sign-out feedback | N/A: no market values |
| Search dialog | Labelled search-results skeleton | Icon, explanation, Reset search and focus input | Existing request Retry | N/A: selecting a link navigates | Missing quote cells remain unavailable |
| Global error | N/A: boundary renders after failure | N/A | Honest failure explanation and Reload view | N/A | N/A |
| Not found | N/A: static result | Missing-page explanation and Explore stocks | N/A: route recovery is its primary action | N/A | N/A |

## Cross-screen behavior

- `accountStatus`, `accountError` and `retryAccount` reuse the existing loader, request deduplication and owner-generation guard. Account errors are independent of quote errors. A delayed response cannot restore a signed-out owner's account.
- Full research and Portfolio charts disclose locally paginated data, 25 rows at a time, without market requests. Instrument/range changes reset pagination; a timed refresh preserves the current page; shrinking data clamps it. Collapsed content is absent from keyboard navigation.
- Compact sparklines retain meaningful image summaries. Empty Portfolio history remains the approved compact card rather than a fabricated data table.
- Real search links, labelled independent row actions, semantic sortable headers and bounded table scroll regions retain their screen-specific behavior.
- Success notifications originate in mutation handlers; no additional success notifications were introduced for navigation, loading or filtering.

## Evidence mapping

`app.spec.ts` contains deterministic account loading/failure/retry/owner, chart pagination/refresh, search reset/focus, empty Orders, contrast, reduced-motion/reflow, keyboard paper-order, mobile target, global-error and overlay evidence cases. The complete regression also exercises earlier iteration safeguards, null/zero prices, long names, filters, sorting, Undo, failed persistence, dismissal and focus restoration. Final run outcomes are recorded separately in validation results.
