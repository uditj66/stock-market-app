# Stox UI polish — Iteration 2

Date: 23 October 2026. Scope: section 4, global shell only. The user approved **top navigation** after reviewing the linked before/after proposal. Dark remains the default; saved theme preferences and light mode remain available.

## Audit and implementation

| Element | Finding | Result |
| --- | --- | --- |
| Navigation | Sidebar competes with the research workspace | Approved top tabs on desktop/tablet; five labelled bottom tabs on mobile |
| Header | Duplicate Workspace labels and a separate status strip | One logo, navigation, search, compact status, virtual cash and account controls |
| Search | Small launcher lacks the intended field hierarchy | 360–480px at desktop widths; responsive field below; Ctrl K opens the existing search |
| Freshness | Connection state alone can overstate price freshness | Live requires a fresh verified live quote and a current open-session observation; closed sessions show Market closed; other states show Snapshot |
| Copy | Promotional heroes, eyebrows and repeated safety copy | Functional headings and empty states; one footer reading Paper trading · No real orders |
| Account | Repeated paper-trading notices | One small Paper trading badge beside virtual cash in the header |
| Keyboard | Shortcut-opened search lacked a trigger for focus restoration | Escape restores focus to the header search; existing menu and filter keyboard controls retained |

## Navigation approval and evidence

- [Previous sidebar](before-sidebar-1280.png), copied from the validated Iteration 1 screenshot before this pass.
- [Desktop proposal](proposed-navigation-1280.png), [mobile proposal](proposed-navigation-360.png), and [proposal source](navigation-proposal.html). These are mock previews with illustrative values.
- User response: **Approve top navigation (recommended)**. Implementation followed that approval.
- Tabs: Explore, Screener, Watchlist, Portfolio, Orders. Settings and sign-in/sign-out remain in the account menu. Existing URLs are preserved.

| Width | Explore before | Explore after | Stock after | Search after | Auth after |
| --- | --- | --- | --- | --- | --- |
| 360 | [Before](../iteration-1/after-explore-360.png) | [After](after-explore-360.png) | [Stock](after-stock-360.png) | [Search](after-search-360.png) | [Auth](after-auth-360.png) |
| 768 | [Before](../iteration-1/after-explore-768.png) | [After](after-explore-768.png) | [Stock](after-stock-768.png) | [Search](after-search-768.png) | [Auth](after-auth-768.png) |
| 1280 | [Before](../iteration-1/after-explore-1280.png) | [After](after-explore-1280.png) | [Stock](after-stock-1280.png) | [Search](after-search-1280.png) | [Auth](after-auth-1280.png) |
| 1920 | [Before](../iteration-1/after-explore-1920.png) | [After](after-explore-1920.png) | [Stock](after-stock-1920.png) | [Search](after-search-1920.png) | [Auth](after-auth-1920.png) |

Portfolio, watchlist, Orders, screener and settings also have after screenshots at all four widths in this folder. Baseline links above reuse Iteration 1 final screenshots; they are not new live captures. All after screenshots use deterministic market/account fixtures, not a live-market accuracy check.

## Skills and preservation

Applied the requested Vercel React best practices, Web Design Guidelines, shadcn and Upstox skills. The shell reuses installed Base UI components and provider state, with static navigation outside render and the ticking status isolated from shell markup. No dependency was added. No API requests, subscription policy, authentication flow, routes, order execution, database schema or chart data logic changed. The Upstox skill informed the status presentation; no brokerage transaction or account action was performed. Find-skills was not needed for implementation.

Read the installed Next.js client-component and devIndicators guides. The shadcn docs CLI encountered registry DNS failure; official component documentation and installed sources were used instead.

## Changed files in this iteration

- Shell: `components/stox/app-shell.tsx`, `app/globals.css`.
- Not-found copy: `app/not-found.tsx` (removed the remaining eyebrow and decorative heading).
- Functional headings/copy and removal of promotional introductions: `components/stox/ui-patterns.tsx`, `explore-page.tsx`, `market-workspace.tsx`, `account-pages.tsx`, `auth-page.tsx`, `settings-page.tsx`, `stock-page.tsx`, `charts.tsx`, `search-dialog.tsx`.
- Presentation helper: `lib/stox/shell-status.ts`.
- Verification: `tests/shell-status.test.ts`, `tests/browser/app.spec.ts`; navigation preview: `scripts/preview-shell-navigation.mjs`.
- Test-only configuration: `next.config.ts` hides the development indicator only when `STOX_E2E=1`, so it cannot cover the first mobile tab. Normal development settings and production behavior are unchanged.
- Tracking: `STOX_UI_POLISH.md`, this folder. Iteration 1 changes already in the working tree are preserved.

## Scope boundary

Removing Explore/auth hero copy overlaps with later page-specific work because section 4 explicitly requires useful content first and no app-wide marketing copy. Explore table layouts, stock order-panel/range-bar redesign, portfolio consolidation, watchlist actions, screener defaults and comprehensive accessibility/state work remain in Iterations 3–8. Chart range/loading timestamps retain their meaningful separators. The footer keeps the separator explicitly required by the spec.

## Verification

- **38 distinct browser cases verified**; 2 duplicate mobile screenshot matrices intentionally skipped. Full run: 37 passed, one mobile navigation case blocked by the Next.js development indicator. After hiding that indicator for E2E only, the focused final run passed **6 cases**, including desktop/mobile navigation, authenticated Live/Market closed status sizing, and both screenshot matrices. No unresolved test failure remains.
- **20 targeted unit tests passed** across shell-status, UI-format and market-format suites. Includes stale/cached/unverified quotes, current closed exchanges, provider-authentication fallback and retained timestamps.
- **TypeScript, full-project ESLint and production build passed**; `git diff --check` passed. Local verification does not constitute deployment.
- Four-width screenshots: 360, 768, 1280, 1920 CSS pixels. Account screens assert no page-width overflow. Closed-market status and authenticated cash also fit all four widths.
- Keyboard checks cover search shortcut/focus restoration, timestamp tooltip, account menu, custom filter menus, active navigation and selected chart ranges. Mobile tab targets are at least 44×44px.
- The source-pattern audit remains **0 literal colors outside tokens, 0 off-scale Tailwind spacing values, 0 arbitrary radii**; see [audit-after.json](audit-after.json).

The zoom evidence models a 1280×1000 browser at 200% by using its resulting 640×500 CSS viewport, in dark and light themes. This checks reflow and horizontal overflow; it does not automate the browser's zoom UI or test OS magnification. CSS document zoom was replaced because it leaves responsive media queries at the original viewport width.
