# Iteration 7 — Screener

Implements section 9.5 and the approved Screener plan. Dark remains the default. Earlier uncommitted work and iteration evidence are preserved.

## Audit and implementation

The [initial violation table](initial-audit.md) records the baseline. The Screener now has one title, a tooltip-labelled copy icon, deselectable single-selection preset pills, and one desktop filter row. Presets retain the existing numeric thresholds. Value & profitability also requires at least one available financial ratio.

Copy-link success/failure feedback uses an inline polite status so it cannot cover the focused mobile copy button. Invalid shared views offer Reset view without sending an invalid screen request. Zero volume displays as 0 rather than the unavailable marker.

The canonical Screener model defaults to **NSE / volume descending / 50 listings**. It supports legacy gainers/losers aliases, shared search filters and explicit Both mode. Other API consumers retain their existing defaults, including 20-row server pages when size is omitted.

Discrete filters apply immediately. Numeric fields keep incomplete input locally, validate ranges inline and apply valid edits after 300ms. Native history integration follows the installed Next.js documentation. Latest-edit refs, cancelled timers, stale URL-render guards and request abortion protect newer input/results. Back/Forward cancels pending edits and restores URL state. Active filters are individually removable; Clear all returns to the confirmed defaults.

Advanced filters use the installed Base UI/shadcn right sheet or mobile bottom sheet. Both filter and column sheets restore focus to their initiating buttons. Local column visibility starts with all specified columns and resets on reload. The results table uses 56px rows, a minimum 260px company column, full-name titles, independent stock links/bookmarks, right-aligned tabular numbers, contained two-axis scrolling and sticky sortable headers with aria-sort. Header tooltips explain ratios and all-unavailable columns. Missing values remain unavailable; zero and negative values are retained.

Both mode groups only the returned page by ISIN, falling back to instrument key. First appearance orders groups, and member order and exchange-specific quotes remain intact. Totals/page sizes count listings; groups may continue on later pages. Pagination includes listing ranges, 25/50/100 options, previous/next and a labelled bounded page input. Filter, sort and size changes reset page 1.

## Query and migration

The existing market endpoint accepts validated optional pageSize, direction and hasFinancialData, plus change/P-B/ROCE sorting. Its response shape is unchanged. The server adapter preserves SQL response ordering instead of re-sorting individual pages.

`supabase/migrations/20261023193000_screener_controls.sql` replaces only the existing screen_market function. It retains its signature, legacy default page size, invoker security, empty search_path and existing permissions. Filtering and deterministic sorting happen before pagination. Nulls sort last in both directions; ties use name, exchange and instrument key. JSON aggregation explicitly preserves ranking. No tables, brokerage requests or order-execution changes are added.

**Hosted migration not applied.** Review this concrete migration as a separate deployment step, apply it before deploying the dependent application changes, then verify the hosted RPC with representative queries. PGlite exercises PostgreSQL semantics locally; it does not measure hosted query plans, latency or production data quality. The unrelated existing snapshot-index migration was left untouched.

## Screenshots

| Width | Dark before / after | Light before / after |
| --- | --- | --- |
| 360 | [Before](before-dark-360.png) / [After](after-dark-360.png) | [Before](before-light-360.png) / [After](after-light-360.png) |
| 768 | [Before](before-dark-768.png) / [After](after-dark-768.png) | [Before](before-light-768.png) / [After](after-light-768.png) |
| 1280 | [Before](before-dark-1280.png) / [After](after-dark-1280.png) | [Before](before-light-1280.png) / [After](after-light-1280.png) |
| 1920 | [Before](before-dark-1920.png) / [After](after-dark-1920.png) | [Before](before-light-1920.png) / [After](after-light-1920.png) |

Before captures use the existing 25-listing fixture. After captures expand it with 130 additional listings to exercise 50/100-row pagination, while retaining the original listings. Default exchange selection also reduces duplicate exchange listings. These deterministic browser fixtures are not evidence of live-market freshness or correctness. Database tests separately use 260 listings across NSE/BSE.

Filter sheet captures: `filters-desktop.png`, `filters-mobile.png`. Reflow captures: `zoom-{theme}-{project}.png`, using a **640×500 CSS viewport equivalent to 1280×1000 at 200% zoom**. Actual browser-menu zoom was not automated. Regression screenshots are isolated in `regression/`; earlier iteration artifacts were not overwritten.

## Skills and design review

Applied Vercel React Best Practices, Web Design Guidelines, Upstox, shadcn, Supabase and Postgres guidance. Find-skills was unnecessary: installed primitives and existing market/account APIs cover the scope. The shadcn CLI docs command failed DNS lookup, so official Base UI shadcn documentation and installed types supplied the fallback.

Read the installed Next.js search-params and navigation guides. Reviewed the touched UI against the current [Vercel Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md), the official [shadcn Toggle Group](https://ui.shadcn.com/docs/components/base/toggle-group) documentation and [Supabase database functions](https://supabase.com/docs/guides/database/functions). The Supabase markdown changelog fetch failed; its [HTML changelog](https://supabase.com/changelog) was checked as fallback. No new SDK/auth features are used.

Review outcome: semantic links/buttons/table, labelled controls/icons, numeric alignment, truncation, URL-backed query state, inline errors, keyboard tooltips, focus restoration, responsive sheets and safe-area handling are included. Existing shared primitives supply focus rings, live notifications and reduced-motion behavior. Rows are bounded to at most 100 per page; no new virtualization dependency is introduced.

## Validation

- **82 distinct browser cases verified across runs.** The completed 88-case regression run had **81 passed, 1 failed and 6 intentionally skipped duplicate mobile evidence matrices**. The failure was the existing desktop chart-cache reload assertion's 1500ms deadline. The final 20-case targeted run had **18 passed, the same chart deadline failed, and 1 duplicate matrix skipped**. All **17 Screener acceptance cases passed** in that final run, including the final empty-parameter normalization. The desktop chart case then **passed alone with one worker and no concurrent build**. This is combined verification, not a claim that one full run was all green. See browser-regression.log, browser-final.log and chart-cache-isolated.log; the timeout trace is retained.
- The earlier interrupted run is preserved as browser-regression-interrupted.log and is superseded by the completed regression run. It exposed the mobile copy toast covering its trigger; copy feedback now stays inline.
- **141 unit/database tests passed across 24 files.** After the last optional-URL normalization, the **7 Screener query/PostgreSQL tests passed again**. Fixtures contain 260 listings, exercise every sort in both directions across page boundaries, nulls last, negative/zero metrics, deterministic exchange/key ties, listing totals, page boundaries, financial filtering, permissions and legacy aliases. Each of P/E, P/B, ROE and ROCE is tested as the sole available ratio with value zero. Earlier concurrent live-feed startup timeout was resolved by its isolated rerun and the complete serial suite; no feed code changed.
- **TypeScript, full-project ESLint, final touched-file ESLint and final production build passed.** The build was repeated after the final URL normalization. Build and browser servers use separate output directories. The final logs and database-final.log record the completed checks.
- Browser acceptance covers defaults, all presets/deselection, context preservation, legacy search-chip removal, Clear all, invalid numeric ranges/partial input, 300ms debounce with controlled time, stale-response cancellation, shared URLs, reload, Back/Forward, empty optional parameters, malformed-view reset, sorting/aria-sort, column visibility, page sizes/ranges/input bounds, Both grouping without quote merging, null-versus-zero, long names, independent bookmarks, copy success/failure, retry/loading, sheet placement/Escape/focus restoration, 56px rows, 260px company minimum, sticky headers, 44px touch actions and no horizontal page overflow.
- Both-theme screenshots cover 360/768/1280/1920px and 200% viewport-equivalent reflow. Visual review inspected the mobile light layout, desktop light table and desktop filter drawer. Actual browser-menu zoom and physical-device/assistive-technology testing were not performed.
- Muted/gain/loss/neutral text contrast measures **dark 7.04:1–10.12:1; light 4.68:1–5.26:1**. Rendered muted row-hover contrast is **7.56:1 dark / 5.02:1 light**. See contrast-desktop.json and contrast-mobile.json.
- Token audit remains **0 palette literals / 0 off-scale spacing / 0 arbitrary radii**, before and after. See audit-before.json and audit-after.json. [Touched UI review](design-review.md) records the current guideline review and its scope.

Commands and raw results are saved in this folder. [Changed files](changed-files.txt) distinguishes this iteration from pre-existing work. Token scans cover literal palette values outside theme declarations, off-scale Tailwind spacing and arbitrary radii; geometry is excluded from spacing counts.

## Deferred

Application-wide iteration 8 remains pending. No hosted migration, app deployment or real brokerage operation was performed. Hosted performance and live-market accuracy remain outside these local fixture checks.
