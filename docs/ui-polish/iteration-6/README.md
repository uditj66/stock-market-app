# Iteration 6 — Watchlist

Implements section 9.4 and the approved Watchlist plan. Dark remains the default; existing uncommitted work is preserved.

## Initial audit

| Element | Problem | Fix | Severity |
| --- | --- | --- | --- |
| Page | Full-width generic list with introductory copy | 1040px limit, Watchlist title and muted count | Moderate |
| Search | No inline add flow | Labelled debounced search with Add/Saved, pagination and retry | Moderate |
| Rows | Generic table columns and actions | 64px rows, logo/name/ticker, stacked quotes and separate controls | Moderate |
| Buy | No row action | Existing paper-order form in responsive sheet | Moderate |
| Remove | Toggle with generic notification; no recovery action | Explicit remove/restore, pending locks, one Undo toast | Moderate |
| Sorting | No local sort | Name A–Z, descending price and descending 1D change | Moderate |
| Empty state | Duplicate card introductions; no primary action | Icon, short explanation and Explore stocks link | Moderate |
| Discover link | Outlined button | Text link 16px below populated list | Minor |

## What changed

- Watchlist uses a dedicated component, a 1040px maximum width, short heading and count badge. Existing circular symbol marks and shared name/currency/change helpers remain in use.
- Search reuses the existing search endpoint and 250ms cancellable hook, only while a nonempty query is open. Results have independent stock links and Add/Saved actions. Loading skeletons, no-results, retry and pagination are included. Escape dismisses results; focusing the search restores them.
- Saved listings use 64px rows. Names truncate with native full-name titles; ticker/exchange remains visible. Prices and changes are stacked and tabular. The shared instrument-aware formatter preserves point units for saved indices; their Buy action is disabled. Unknown instrument metadata never gets an invented currency label. Company links, Buy and remove buttons are separate keyboard targets. Unknown saved instrument keys remain visible and removable.
- Buy opens a right sheet on desktop and a bottom sheet on mobile, initially in Buy mode. It reuses the exact existing OrderForm, retaining quantity, holdings, balance, session, quote freshness and submission/idempotency checks. Ineligible listings cannot open a buy sheet. Focus returns to the initiating Buy button; dismissal is blocked during submission as on the stock screen.
- Buy is visible on desktop hover/focus and always visible at mobile widths or on touch pointers. Row action targets are at least 44px. Inputs and row geometry use shared tokens.
- Name A–Z is the default local sort; price/change sorts descend. Missing/nonfinite values sort last, including after zero and negative values. Ties use cleaned name, then instrument key. Stored watchlist order is not mutated.
- Removal waits for persistence/account refresh. Undo sends explicit saved=true using the existing request contract, so an already-restored listing stays saved. The same toast changes to pending/restored/error status; retry remains available after failures. Pending actions are locked per instrument and generic duplicate notifications are suppressed. Removal and successful Undo return focus to inline search.
- Empty lists retain search and offer Explore stocks. Discover more listings links to the existing screener, 16px below a populated list.

## Boundaries and skills

Applied Vercel React Best Practices, Web Design Guidelines, Upstox and shadcn. Reused installed Base UI/shadcn controls and the shared order form. Read the installed Next.js Link guide and current official [Sheet](https://ui.shadcn.com/docs/components/base/sheet), [Toast](https://ui.shadcn.com/docs/components/base/toast), and [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md). The shadcn CLI docs lookup failed with DNS resolution; official web documentation and installed types supplied the fallback. Find-skills was not needed.

The internal watch helper accepts optional explicit saved state and notification control; existing toggle callers are preserved. The server API, database schema, routes, brokerage SDK and order-execution logic are unchanged. Existing quote subscriptions remain account/listing based. No extra historical requests, sparklines, drag reorder or real brokerage orders were added.

## Changed files

- `components/stox/watchlist-page.tsx`: Watchlist, inline search, actionable Undo and order sheet.
- `components/stox/account-pages.tsx`: re-export of isolated Watchlist; other account pages retain behavior.
- `components/stox/provider.tsx`: optional explicit saved-state/notification options and existing per-key mutation lock.
- `components/stox/order-panel.tsx`: exports the existing OrderForm for reuse; form behavior is unchanged.
- `lib/stox/watchlist.ts` and `tests/watchlist.test.ts`: deterministic presentation sorting and meaningful edge-case coverage.
- `app/globals.css`: Watchlist layout/dimension tokens, responsive actions and sheet styles.
- `tests/browser/app.spec.ts`: focused Watchlist behavior, failures, keyboard, quote, contrast and evidence checks; fixture sign-in waits for hydration. Regression evidence paths use this iteration to preserve earlier artifacts.
- `STOX_UI_POLISH.md` and this folder: tracker, changelog, audit and validation evidence.

## Screenshots

Before and after use the same deterministic account/market fixtures. They do not certify live-market accuracy.

| Width | Empty before / after | Populated before / after |
| --- | --- | --- |
| 360 | [Before](before-empty-dark-360.png) / [After](after-empty-dark-360.png) | [Before](before-populated-dark-360.png) / [After](after-populated-dark-360.png) |
| 768 | [Before](before-empty-dark-768.png) / [After](after-empty-dark-768.png) | [Before](before-populated-dark-768.png) / [After](after-populated-dark-768.png) |
| 1280 | [Before](before-empty-dark-1280.png) / [After](after-empty-dark-1280.png) | [Before](before-populated-dark-1280.png) / [After](after-populated-dark-1280.png) |
| 1920 | [Before](before-empty-dark-1920.png) / [After](after-empty-dark-1920.png) | [Before](before-populated-dark-1920.png) / [After](after-populated-dark-1920.png) |

Matching light-theme images use `light` instead of `dark`. Sheet captures are `order-desktop.png` and `order-mobile.png`. The 200% checks use a 640×500 CSS viewport, equivalent to 1280×1000 at 200% zoom; browser zoom menus are not automated. Both-theme reflow images use `zoom-{theme}-{project}.png`.

## Verification

- **65 distinct browser cases verified.** The full 70-case run finished with **61 passed, 4 failed and 5 intentionally skipped duplicate mobile screenshot matrices**. After correcting index-list selectors/point formatting and adding hydration-aware test sign-in, the **four failed cases passed on rerun**. This is combined verification, not a claim that all 65 passed in one full run.
- Focused Watchlist acceptance run: **13 passed, 1 duplicate mobile matrix skipped**. Verified add, exchange-specific saves, duplicate prevention, removal, Undo, concurrent restoration, failed mutations, retry, pending controls, order-sheet placement/validation/focus, search cancellation/no-results/error/retry/pagination, sorting, zero/negative/missing values, long names, row heights, mobile targets and zoom reflow.
- Final rendered hover contrast run: **2 passed** (desktop/mobile, both themes). The previous secondary hover surface gave muted light text **4.48:1**; rows now use the existing card surface, yielding **5.02:1** in light mode. Main muted/gain/loss/neutral pairs measure **dark 7.04:1–10.12:1; light 4.68:1–5.26:1**. Measurements include actual row hover: [desktop](contrast-desktop.json), [mobile](contrast-mobile.json).
- **30 unit tests passed** across watchlist ordering, domain analytics, shared formatting and shell status. Sorting tests cover null/nonfinite prices, zero/negative values, stable exchange-key ties, unknown keys and unmodified stored order.
- **TypeScript, full-project and touched-file ESLint, final production build and diff checks passed.**
- Before/after screenshots cover 360/768/1280/1920px in dark/light, plus responsive order sheets and both-theme 200% viewport-equivalent reflow. Visual review inspected populated mobile light and the desktop right-side order sheet. Earlier iteration screenshots remain intact; cross-screen regression captures are in `regression/`.
- Token audit: **0 → 0** palette literals outside tokens, **0 → 0** off-scale spacing and **0 → 0** arbitrary radii.
- Design review: the new Watchlist uses semantic stock links/actions, labelled input and buttons, visible keyboard focus, independent row controls, shared formatters, token-based sizing and accessible hover surfaces. The shared order form and Base UI sheets retain focus trapping and safe submission behavior.

Token scans cover palette literals outside token blocks, off-scale Tailwind spacing and arbitrary radii. [Before](audit-before.json) and [after](audit-after.json) include scan scope and exclusions.

## Deferred

Optional sparklines and drag reorder are intentionally omitted, as approved. Screener (7) and application-wide states/accessibility certification (8) remain pending. No deployment or live brokerage operations are included.
