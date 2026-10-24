# Iteration 5 — Portfolio

Implemented section 9.3 of `STOX_UI_POLISH.md`. Earlier uncommitted changes are preserved.

## Audit before implementation

| Element | Problem | Fix | Severity |
| --- | --- | --- | --- |
| Summary | Four cards and repeated explanatory copy | One summary with inline values and tooltip definitions | Moderate |
| History | Generic empty state and visible recording footnote | 192px empty card, 280px populated canvas, tooltip details | Moderate |
| Allocation | Cash-only allocation and stretched card | Hidden without holdings, content-fit height, 8px tracks | Moderate |
| Holdings | Old columns, only company text navigates | Spec columns, 64px rows, real whole-row stock links | Moderate |
| Empty holdings | No icon or primary action | Icon, one-line explanation, Explore stocks link, 48px padding | Moderate |
| Heading | Your portfolio plus subtitle, outlined history action | Portfolio and ghost Trade history link | Minor |
| Zero returns | Already neutral | Preserve and verify neutral formatting | Minor |

## Implementation

- One Current value summary retains holdings plus cash. Invested, Unrealised P&L and Realised P&L use shared currency/change helpers; definitions are keyboard-accessible tooltips. Positive and negative returns carry signs; zero and unavailable values remain neutral.
- Recorded history stays dynamically imported. Zero/one observations show a 192px empty card; two or more show the existing 280px chart. Recording cadence and return-on-initial-cash detail moved to a tooltip. No synthetic history is generated.
- Allocation is hidden without holdings, fits its content alongside history and uses 8px tracks. Visual review also exposed allocation fills referencing build-time-only Tailwind aliases; fills now use runtime palette tokens directly. Incomplete prices retain the existing warning and suppress allocation percentages instead of treating missing holdings as zero.
- Holdings show Company, Market price (1D %), Returns (₹ and %), and Current / Invested. Names truncate with full-name titles; ticker/exchange and quantity remain visible. Rows are 64px with a native stock link stretched over the row, supporting keyboard and browser link behavior.
- A labelled, focusable scroll region contains the holdings table on narrow screens and long lists. Headers remain sticky inside the region. Numeric columns use tabular figures and right alignment. Strongest/weakest holding information remains as compact text below the table.
- Empty holdings use the existing shadcn Empty composition with an icon and Explore stocks primary link. Trade history retains its route with ghost styling and link semantics.

## Skills and boundaries

Applied Vercel React Best Practices, Web Design Guidelines, Upstox and shadcn. Read the installed Next.js Link guide, React dynamic-import guidance, installed Base UI components and current official [Card](https://ui.shadcn.com/docs/components/base/card), [Tooltip](https://ui.shadcn.com/docs/components/base/tooltip), [Empty](https://ui.shadcn.com/docs/components/base/empty), and [Table](https://ui.shadcn.com/docs/components/base/table) docs. The CLI documentation lookup failed with registry DNS resolution; the official web docs supplied the fallback. Reviewed the current [Vercel Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md). The master spec's sentence-case and scope rules take precedence over generic advice.

The Upstox skill was reviewed for quote/portfolio boundaries. This UI continues to use Stox's existing paper account and analytics, rather than calling brokerage holdings or executing SDK orders. No API, schema, route, provider, quote-subscription or valuation logic changed. No dependencies were added. Find-skills was not needed.

## Changed files

- `components/stox/portfolio-page.tsx`: Portfolio composition and presentation.
- `components/stox/account-pages.tsx`: re-exports the isolated Portfolio component; Watchlist and Orders retain their behavior.
- `components/stox/charts.tsx`: portfolio chart height consumes its shared dimension token.
- `app/globals.css`: portfolio sizing/layout tokens and table/summary/allocation styles.
- `tests/browser/app.spec.ts`: updated Portfolio copy assertions, reusable account fixture injection, and focused behavior/evidence checks.
- `STOX_UI_POLISH.md` and this evidence folder: progress, audit and validation.

## Screenshots

All screenshots use deterministic account/market fixtures, not live market verification. Before and after were captured in this iteration from the same empty/populated fixtures.

| Width | Empty before / after | Populated before / after |
| --- | --- | --- |
| 360 | [Before](before-empty-dark-360.png) / [After](after-empty-dark-360.png) | [Before](before-populated-dark-360.png) / [After](after-populated-dark-360.png) |
| 768 | [Before](before-empty-dark-768.png) / [After](after-empty-dark-768.png) | [Before](before-populated-dark-768.png) / [After](after-populated-dark-768.png) |
| 1280 | [Before](before-empty-dark-1280.png) / [After](after-empty-dark-1280.png) | [Before](before-populated-dark-1280.png) / [After](after-populated-dark-1280.png) |
| 1920 | [Before](before-empty-dark-1920.png) / [After](after-empty-dark-1920.png) | [Before](before-populated-dark-1920.png) / [After](after-populated-dark-1920.png) |

Matching light-theme screenshots use `light` in place of `dark` in each filename. Mobile fixed navigation appears at the first viewport's bottom in full-page captures; the rest of the page remains reachable by scrolling.

The 200% check uses a 640×500 CSS viewport, equivalent to a 1280×1000 browser at 200% zoom. It verifies reflow rather than automating the browser's zoom menu. Both-theme images are named `zoom-{theme}-{project}.png`.

## Verification

- Full browser regression run: **52 passed, 4 intentionally skipped duplicate mobile evidence matrices**. All runnable cases passed in the same run. The four-width matrix is executed in the desktop project with explicit viewport resizing; mobile behavior cases also run in the mobile project.
- Final focused runtime-fill/whole-row-navigation verification: **2 passed** (desktop/mobile), after the allocation palette correction. Earlier exploratory failures are superseded by these successful final results.
- **26 unit tests passed** across domain analytics, UI formatting, market formatting and shell status.
- **TypeScript, full-project ESLint, final touched-file ESLint, final production build and diff checks passed.**
- Verified zero/one/two observations; cash-only and mixed holdings; signed gains/losses and neutral zero; missing quotes without invented zeros; stale quote disclosure; long-name truncation; 64px rows; 8px allocation tracks; whole-row mouse and keyboard navigation; sticky headers in a long holdings list; tooltip Tab/Escape behavior; mobile 44px info targets; both-theme four-width overflow and 200% reflow.
- Measured text contrast for muted/gain/loss/neutral on page/card surfaces: **dark 7.04:1–10.12:1; light 4.68:1–5.26:1**. Measurements: [desktop](contrast-desktop.json), [mobile](contrast-mobile.json).
- Final visual review inspected populated desktop dark and tablet light layouts plus mobile light empty state; final screenshots confirm visible allocation fills. Regression screenshots are kept in `regression/`, preserving earlier iterations' evidence.
- Design review: `components/stox/portfolio-page.tsx` passes the applicable semantic navigation, accessible-name, focus, truncation, numeric formatting and responsive checks; portfolio styles use existing semantic palette and shared tokens.

Token audit: **0 → 0** literal colors outside token declarations, **0 → 0** off-scale spacing, **0 → 0** arbitrary radii. See [before](audit-before.json) and [after](audit-after.json) for scope and exclusions.

Initial sandbox runs could not canonicalize the Windows project path (Next.js) or rename temporary files (Vitest). Tests were rerun with filesystem access; only successful final executions count as verification.

## Deferred

Watchlist (6), Screener (7), and comprehensive application-wide states/accessibility QA (8). Dark remains the default. No deployment or live-market certification is included.
