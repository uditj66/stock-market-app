# Iteration 8 — Mobile, states, accessibility and final QA

24 October 2026. **Automated acceptance passed; iteration 8 is complete within the approved verification boundary.**

Implemented screen-shaped loading, independent account loading/error/retry state, actionable empty states, real search-result links, safe feedback placement, stronger semantic control borders, accessible chart data and contained Orders/chart tables. The approved navigation and dark default remain. Account owner guards, request deduplication, market subscriptions, calculations, paper-order validation and existing single Watchlist Undo are preserved.

Vercel React Best Practices, current Web Design Guidelines, Upstox and shadcn/Base UI guidance were applied. Supabase auth guidance was consulted for internal account state; no schema or hosted database changes were made. No unresolved skill capability gap required find-skills.

## Evidence

- [Initial audit](initial-audit.md), [screen/state matrix](state-matrix.md), [guideline review](guideline-review.md), [touched files](changed-files.txt), [manual follow-ups](manual-follow-ups.md).
- `before-{screen}-{theme}-{width}.png`: 80 baseline images, 10 primary routes × 4 widths × 2 themes.
- `after-{screen}-{theme}-{width}.png`: the matching final matrix at **360, 768, 1280, 1920px**.
- `state-*.png`: loading, empty, failure, overlays, chart data and success at **360/1280px**, dark/light. Success-toast names describe the starting theme; that action changes to the opposite theme.
- `error-{width}-{project}.png`: intentionally triggered global error and retry, using a browser-only invalid fixture.
- `zoom-*.png`: **640×500 CSS viewport**, equivalent in available CSS space to 1280×1000 at 200% zoom. **This is not actual browser-menu zoom.** Older regression cases also exercise CSS/document zoom, which is not browser-menu zoom either.
- `regression/**`: fresh earlier-iteration regression screenshots, isolated from previous evidence. Some additional per-test screenshots remain in Playwright's temporary `test-results/` directory.

The primary matrix includes Explore, stock, index, Screener, Watchlist, Portfolio, Orders, authentication, Settings and not-found. Account routes use deterministic account fixtures. Guest access, failed loading, stale/unavailable values, mutation failure/Undo, long names and financial edge cases are exercised separately. The global-error boundary has an initial source audit and after-state captures; no before screenshot of that transient boundary was captured.

## Chart access and performance

Full stock and Portfolio charts have a collapsed **View chart data** disclosure. It renders loaded values chronologically in 25-row local pages. Stock values use the existing instrument-unit policy; unavailable volume remains unavailable and recorded zero remains zero. Portfolio values use the existing currency formatter. Instrument/range changes reset pages, refreshes preserve pages, and shrinking data clamps pages. Compact sparklines keep meaningful summaries. Existing chart rendering, pointer inspection, dynamic imports and empty-chart geometry remain.

The cache regression now holds responses until cached content is verified after reload/new-tab hydration. It retains the existing cached-selection **<100ms** assertion instead of treating a 1.5-second development bootstrap deadline as a cache-access requirement.

## Contrast and token audit

Computed contrast reports are in `contrast-desktop.json`, `contrast-mobile.json` and `contrast-overlays.json`. The audit composites CSS backgrounds and translucent colors, normalizes CSS color syntax through the browser canvas, and measures rendered text, control icons/borders and representative resting/hover/selected/focus states. Normal text requires **4.5:1**, large text and essential controls **3:1**. Disabled controls and visually hidden content are excluded. Reduced motion removes fade timing during measurements. This does not exhaustively model ancestor opacity, every canvas-drawn pixel, every browser or assistive-technology behavior.

Initial measurements caught Recharts' default dark-theme axis labels at **2.91:1**. Axis labels now use the semantic muted-foreground token. Control borders have a separate semantic token so increasing their contrast does not lighten input backgrounds. Hover variants use opaque semantic colors. Focus rings retain their semantic color and visible outline.

`audit-before.json` covers globals and shared/UI screen components. `audit-after.json` expands this to include root `app/*.tsx`. Both scans report **0 literal colors outside theme blocks / 0 off-scale spacing / 0 arbitrary radii**; the expanded scan includes the repaired error/not-found spacing. This is the script's defined static scope, not a claim that numerical chart geometry or all dependency code contains no literal dimensions.

## Validation and rerun history

- Unit/local database fixtures: **25 files, 143 tests passed** (`unit-database.log`).
- TypeScript and full ESLint: passed, including the final recovery fix (`typecheck-last.log`, `eslint-last.log`).
- Production build: passed, independently of browser execution (`production-build.log`, `production-build-last.log`).
- Diff check: passed; Git printed only existing LF/CRLF normalization warnings (`diff-check.log`, `diff-check-last.log`).
- Complete browser regression: **101 passed, 9 intentional skips** (`browser-final.log`). After the final Watchlist reset/focus and shared result-announcement addition, the final affected browser run passed **8 cases**, with 2 intentional skips (`browser-last.log`), following a fresh successful production build. The full 101-case run preceded that last small addition; the affected rerun verifies the final source.

Earlier runs are retained rather than presented as final passes:

| Log | Outcome / correction |
| --- | --- |
| `baseline.log` | 1 primary before-matrix case passed |
| `behavior-first.log` | 4 passed, 6 failed; corrected candle/clock fixtures and rendered search-link semantics |
| `behavior-second.log` | 8 passed after those corrections |
| `a11y-first.log` | 5 passed, 1 failed; exposed the actual chart-axis contrast defect |
| `contrast-final.log` | 2 passed after the axis-token repair |
| `keyboard-touch-first.log` | 4 passed, 1 skipped, 1 failed; exposed a 20px Explore link |
| `states-targets-final.log` | 6 passed, 2 intentional skips; fixed Explore target, checked timed chart refresh, reduced motion and representative overlays |

See [validation results](validation-results.json), [screenshot manifest](screenshot-manifest.json) and [final definition-of-done assessment](definition-of-done.md). All 80 before and 80 after primary captures are present, with 44 transient/overlay, 32 viewport-equivalent reflow and 4 global-error captures. Manual device, screen-reader, actual browser zoom and hosted performance checks are not included in automated completion. Iteration 7's hosted migration remains a separately reviewed deployment prerequisite. No application-wide WCAG certification is claimed.

Measured minimum contrast across primary-screen reports: text **4.53:1**, essential control borders/icons **4.56:1**, focus outlines **4.89:1**. Both primary reports and the 44-state overlay report contain zero failures. [Measured summary](validation-results.json).

The 9 full-run skips are duplicate mobile evidence matrices (the desktop cases explicitly loop over responsive widths) and the desktop copy of the mobile-only target audit. The 2 final-run skips follow the same intentional evidence/mobile-only pattern. Browser checks run against the local Next development server with deterministic fixtures, separately from the successful production builds. Development logs retain Node color-environment warnings and Next client-navigation script-tag warnings; these did not fail assertions. No hosted runtime verification is implied.

## Deployment update — 24 October 2026

The user confirmed that the migration was applied and authorized pushing the completed code. This is user-confirmed deployment information, not an independent hosted database verification. The acceptance results above retain their original local-run scope.
