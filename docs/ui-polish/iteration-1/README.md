# Stox UI polish — Iteration 1

Date: 23 October 2026. Scope: bugs B1–B6, semantic tokens, shared formatting, debug-copy removal, and shared primitives. Iterations 2–8 are not implemented by this pass.

## Audit before implementation

| Element | Problem | Fix | Severity |
| --- | --- | --- | --- |
| Collapsed sidebar | Labels clipped next to icons; Activity represents order history | Hide labels, keep accessible names and focus/hover tooltips; 64px rail; distinct settings/order icons; rename to Orders | Critical |
| Timeframe chips | Selected style conflicts with Base UI state attributes and utility-layer styles | Shared selected tint, brand text, weight 600; retain the displayed range during pending requests | Moderate |
| Changes and P&L | Zero is green and gets a plus sign/arrow | Shared direction helper; neutral rounded zero; no sign/arrow | Moderate |
| Company names | Raw provider casing and incomplete trailing brackets | Shared name helper and full-name title tooltip; retain ticker case | Moderate |
| Filter menu | Full-width trigger produces oversized popup | Compact trigger, bounded scroll menu, keyboard navigation; mobile bottom sheet with focus restoration | Moderate |
| Shared components | Multiple radii, spacing values, palette fallbacks, card shadows | Existing palette consolidated into semantic tokens; common component rules | Moderate |
| Visible diagnostics | Coverage/backfill counts, listing internals and repeated observation labels | Remove the specified copy; preserve useful price freshness | Minor |

## Implemented

- `app/globals.css` is the token source. Brand and gain have independent tokens, retaining the existing palette. Layout spacing, control/card/modal radii, typography, floating-layer shadow, overlay, focus, and neutral states are shared.
- Dark is the default, explicitly selected by the user during this iteration. Existing saved theme choices still apply; light remains available.
- Sidebar labels are fully hidden when collapsed, with accessible names and tooltips. Expanded navigation includes Explore, Screener, Watchlist, Portfolio, Orders, and Settings. The existing fixed full-height sidebar and mobile drawer remain.
- `lib/stox/format.ts` defines currency, percentage/change, volume, direction, name and symbol-initial helpers. Existing `money`/`percent` exports delegate to it, preserving their callers. Index values remain points, not rupees. Missing values remain unavailable.
- The chart already passed its displayed range to its caption and data. That behavior is preserved, including during pending/failed range requests. The selected state is now styled through the primitive's actual pressed attributes.
- Names are cleaned in search, shared tables, the stock heading and account tables. The helper cleans typography without inventing expanded company identities absent from the provider.
- Desktop filters use the existing Base UI Select. Mobile uses the existing Sheet with selected-option focus, arrows/Home/End, type-ahead, Enter, Escape, and focus restoration. A matching skeleton prevents a desktop trigger from taking focus before the mobile breakpoint hydrates.
- Flat cards, common controls/chips, numeric table cells, dense/airy shared table rows, circular symbol tiles, and toast timeout/placement use shared rules. Shared stock rows navigate through their existing link; watchlist buttons remain separate controls.
- Removed the section 8 coverage cards/counts, ratio/backfill diagnostics, observation lines, listing classification/lot/status/catalogue details and screener footnote. A concise price timestamp remains.

## Static audit

| Metric | Before | After |
| --- | ---: | ---: |
| Literal colors outside theme declarations | 19 | 0 |
| Off-scale Tailwind padding/margin/gap values | 97 | 0 |
| Arbitrary CSS/Tailwind radii | 29 | 0 |

Reproduce with `node scripts/ui-polish-audit.mjs after`. Full file-by-file counts and the exact scan scope/method are in `before.json` and `after.json`. These are source-pattern counts, not a claim that every dimension or chart coordinate is a spacing value. Named Tailwind scale tokens and centralized palette declarations are allowed. Page-specific layout restructuring remains in later iterations.

## Evidence and verification

All browser checks use deterministic market/account fixtures, not live orders or live-market accuracy checks.

- Before: Explore and stock detail at 360, 768, 1280 and 1920px (`before-*.png`).
- After: those screens plus portfolio, watchlist, Orders, screener and settings at the same widths (`after-*.png`).
- Desktop collapsed-sidebar and desktop/mobile filter-open evidence are included.
- Keyboard checks cover the sidebar tooltip, 160–200px trigger width, last menu item visibility within its scroll container (including a hit-test against overlapping arrows), Escape/focus restoration, selected timeframe persistence and range/caption agreement.
- `zoom-*.png` records 200% document zoom on Explore, stock detail, portfolio and screener in both themes, with page-width overflow assertions. This is Chromium document zoom, not an OS-level magnifier test.
- Formatter/domain tests check Indian grouping, negative/zero/missing values, index units, company casing/brackets, and symbol initials.
- Production build, TypeScript and ESLint results are recorded in the completion entry below.

Measured contrast on surface/background (WCAG relative luminance, using the unchanged palette):

| Theme | Muted text | Gain | Loss |
| --- | --- | --- | --- |
| Light | 5.02 / 4.68 | 5.26 / 4.89 | 5.11 / 4.76 |
| Dark | 7.56 / 8.38 | 9.13 / 10.12 | 7.04 / 7.80 |

Raw measurements: `contrast.json`. These cover the main text/background pairs; the comprehensive accessibility/state audit remains Iteration 8.

## Changed files

The exact source-file list is in `changed-files.txt`. Main groups:

- Tokens/theme default: `app/globals.css`, `app/layout.tsx`.
- Shared UI and consumers: `components/stox/app-shell.tsx`, `market-select.tsx`, `ui-patterns.tsx`, `explore-page.tsx`, `screener-page.tsx`, `search-dialog.tsx`, `stock-page.tsx`, `candle-chart.tsx`, `account-pages.tsx`, `auth-page.tsx`, `settings-page.tsx`.
- Primitive styling: existing controls, cards, selects, sheets/dialogs, sidebar, tooltip, toast and supporting field/chart components under `components/ui/`.
- Formatting: `lib/stox/format.ts`, with compatibility delegates in `domain.ts` and `market-format.ts`.
- Verification: `tests/ui-format.test.ts`, `tests/market-format.test.ts`, `tests/browser/app.spec.ts`, `scripts/ui-polish-audit.mjs`.
- Tracking/evidence: `STOX_UI_POLISH.md`, this report, audit/contrast JSON, screenshots.

No API handlers, market-data requests, order execution, chart subscription logic, database schema, or route definitions were changed.

## Deliberately deferred

Navigation redesign/approval, status-strip and shell-copy changes (Iteration 2); Explore hero removal/layout (3); stock order panel and chart-axis/layout changes (4); portfolio restructuring (5); watchlist search/sorting/Undo (6); screener defaults/filter redesign/sorting/pagination changes (7); comprehensive states and accessibility review (8). Removing the two debug-copy cards overlaps with a later Explore requirement because section 8 explicitly places their removal in Iteration 1.

The shadcn CLI docs command encountered a registry DNS failure; official shadcn/Base UI documentation and the installed component sources were used. Next.js/Vitest initially hit Windows sandbox path/temp-file restrictions; verification was rerun with elevated local permissions.

## Completion checks — 23 October 2026

- Full Playwright suite: **34 passed, 2 skipped** (duplicate mobile evidence runs; those tests explicitly visit all four required widths in the desktop project). Covers feed continuity, search, chart ranges/cache/units, filter navigation, account protections, paper buys/sells, theme persistence, sidebar, keyboard and zoom.
- Formatter/domain regression suite: **22 passed** across `ui-format`, `market-format`, and `domain`.
- `tsc --noEmit`: passed.
- ESLint on application/components and changed helpers/tests/audit script: passed.
- `next build`: passed.
- After visual review, the affected menu/navigation/filter checks passed again: **10 passed, 2 duplicate evidence runs skipped**. The menu now has one scroll container, with space reserved for its arrows so the final option is unobstructed.
- Final evidence refresh after the explicit width-token adjustment: **4 passed, 2 duplicate evidence runs skipped**; production build and final lint checks also passed.
- Spec tracker: only Iteration 1 checked. Theme decision recorded as Dark.

The screenshot tests retain the caret rather than temporarily changing input styles during hydration, and wait for the actual chart before capturing stock pages. This avoids development-only screenshot artifacts. Full accessibility certification and live-market validation are outside this iteration.

## Screenshot index

| Width | Explore before | Explore after | Stock before | Stock after |
| --- | --- | --- | --- | --- |
| 360 | [Before](before-explore-360.png) | [After](after-explore-360.png) | [Before](before-stock-360.png) | [After](after-stock-360.png) |
| 768 | [Before](before-explore-768.png) | [After](after-explore-768.png) | [Before](before-stock-768.png) | [After](after-stock-768.png) |
| 1280 | [Before](before-explore-1280.png) | [After](after-explore-1280.png) | [Before](before-stock-1280.png) | [After](after-stock-1280.png) |
| 1920 | [Before](before-explore-1920.png) | [After](after-explore-1920.png) | [Before](before-stock-1920.png) | [After](after-stock-1920.png) |

[Collapsed sidebar](after-sidebar-collapsed.png) · [Desktop filter](after-filter-desktop.png) · [Mobile filter](after-filter-mobile.png). Account-screen and zoom captures are in the same folder.
