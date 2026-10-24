# Stox UI polish — Iteration 3: Explore

Date: 23 October 2026. Scope: section 9.1 only. The approved dark default, top navigation and five-tab mobile navigation are preserved. Iterations 4–8 remain pending.

## Audit before implementation

| Element | Problem | Fix | Severity |
| --- | --- | --- | --- |
| Results rows | Price and percentage occupy separate columns | One stacked price/change cell, ticker-only subtitle, fixed action column | Moderate |
| Discovery controls | Presets beside the heading and filter on another row | Presets below the heading, compact filter right-aligned alongside them | Moderate |
| Index cards | Percentage only; roomy shared padding | Point change plus percentage, 16px token padding and equal heights | Moderate |
| Portfolio rail | Sticky offset can sit behind the global header | Offset from the current shell height plus 24px; retain only the portfolio summary | Moderate |
| Results link | Outlined button competes with the list | Small text link below the table | Minor |

Promotional banners and extra right-rail cards were already removed in earlier iterations. No additional deletion was required for those items.

## Implemented

- Explore uses an opt-in layout on the existing shared `StockTable`. Watchlist and Screener retain their current layouts for their own iterations.
- Three columns: flexible company name, a 140px content area for price/change, and a bookmark target. Prices use 16px/600; change uses the section 9.1-specific 13px token. Rows remain 64px with an ellipsized company name and full-name title tooltip. The second line is ticker only; exchange remains in the link's accessible name and stock details.
- Whole-row navigation remains a real link, with a separate watchlist button. Table headers remain semantic and stay below the sticky shell while scrolling.
- Index cards display point changes, without a rupee symbol, followed by the percentage. Equal-height cards use the 16px spacing token; loading placeholders reserve the price/change structure.
- Active/Gainers/Losers remain the existing Base UI ToggleGroup and URL state. The 192px stock-group control stays on the same row at wider widths; at narrow mobile widths it wraps below the chips and remains right-aligned. Its existing desktop popup and mobile bottom sheet are reused.
- The 320px desktop rail contains only the portfolio summary. Its sticky offset accounts for both the one-row and two-row shell heights. It moves below the list at smaller widths.
- Open screener remains a small section-header link with an arrow. View all matching listings is now a text link and preserves the selected universe/preset in its URL.
- The shared market-change formatter accepts an optional percentage while preserving existing callers. It uses the provider's absolute change; missing amounts are not derived from price or percentage. Partial percentage values keep their sign when the amount is unavailable. Zero remains neutral.

## Skills and boundaries

Applied the requested Vercel React Best Practices, Web Design Guidelines, shadcn and Upstox skills. Existing Base UI primitives, shared formatting and cached `Intl.NumberFormat` instances are reused. Presentation remains derived during render with no additional effects, subscriptions, dependencies or requests. Read the installed Next.js client-component guide before editing.

The shadcn docs CLI hit a registry DNS failure; official [Table](https://ui.shadcn.com/docs/components/base/table) and [Toggle Group](https://ui.shadcn.com/docs/components/base/toggle-group) documentation and installed sources supplied the component reference. Reviewed the [current Vercel Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md). Find-skills was not needed.

No API handlers, fetching, market subscription rules, routes, authentication, order execution, chart logic or database schema changed. No Upstox account operation was performed. Existing uncommitted work is preserved.

## Changed files

- `components/stox/explore-page.tsx`: index cards, discovery controls, rail and text links.
- `components/stox/ui-patterns.tsx`: optional Explore table layout and shared market-change presentation.
- `app/globals.css`: scoped Explore layout, sticky offsets and semantic dimension/type tokens. The broader regression run also exposed a mobile toast override covering header controls; it now uses the existing header-offset token.
- `lib/stox/market-format.ts`: optional combined change/percentage formatting.
- `tests/market-format.test.ts`, `tests/browser/app.spec.ts`: formatting and UI verification. Screenshot output now targets this iteration's folder, preserving earlier evidence.
- `STOX_UI_POLISH.md` and this evidence folder: progress and report.

## Before and after

Before images are copied from validated Iteration 2 final screenshots. After images use deterministic API/account fixtures, not live-market verification. Fixed mobile navigation appears at the first viewport's bottom in full-page screenshots; the page continues below it.

| Width | Before | After |
| --- | --- | --- |
| 360 | [Before](before-explore-360.png) | [After](after-explore-360.png) |
| 768 | [Before](before-explore-768.png) | [After](after-explore-768.png) |
| 1280 | [Before](before-explore-1280.png) | [After](after-explore-1280.png) |
| 1920 | [Before](before-explore-1920.png) | [After](after-explore-1920.png) |

Dark/light Explore captures (`after-explore-dark-*.png`, `after-explore-light-*.png`), filter-open evidence, account screen compatibility captures and 200% zoom reflow evidence are also stored here. The 200% check uses the 640×500 CSS viewport corresponding to a 1280×1000 browser window at 200% zoom; it checks reflow rather than automating the browser's zoom menu or OS magnification.

## Verification

- **40 distinct browser cases verified.** Full run: 38 passed, 2 failed, 2 intentionally skipped duplicate mobile screenshot matrices. The mobile index flow exposed a toast overlapping the header; corrected its existing offset token, then the index flow passed. The mobile chart-cache reload exceeded its 1500ms bound under the concurrent suite and passed in isolation without a chart-code or timeout change. Both targeted mobile retests passed. Final Explore/menu/evidence refresh: **5 passed, 1 duplicate matrix skipped**. No unresolved test failure remains.
- **21 unit tests passed** across market-format, UI-format and shell-status suites. Combined formatting checks cover gains, losses, zero, partial/missing values and index points.
- **TypeScript, full-project ESLint, final production build and `git diff --check` passed.** This is local verification; no deployment was performed.
- Verified 64–72px row height, 16px price/13px change typography, three table columns, equal index-card heights, one portfolio card, correct desktop sticky positions and no horizontal page overflow at all four widths in both themes.
- Keyboard checks cover discovery chips, URL-backed selection, menu arrows/Home/End/type-ahead, last-option visibility, Escape/focus restoration and row navigation. Existing account, paper-trading, search, chart and shell regressions remain covered. Comprehensive accessibility certification remains Iteration 8.

The source-pattern audit remains **0 → 0** for literal colors outside tokens, off-scale Tailwind spacing and arbitrary radii. See [before](audit-before.json) and [after](audit-after.json). The audit scope and exclusions are included in the JSON; these counts do not classify every dimension as spacing.

## Deferred

No work from Iterations 4–8 was implemented: stock detail/order panel, portfolio consolidation, watchlist actions, screener default/filter redesign and comprehensive accessibility/state review remain pending. Shared row behavior is opt-in for Explore. No new product decision is needed for this iteration.
