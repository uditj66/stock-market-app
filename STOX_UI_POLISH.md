# STOX UI/UX POLISH: MASTER SPEC

> Put this file in the repo root (e.g. `STOX_UI_POLISH.md`) and tell the agent to read it at the start of every iteration.
> Use it in iterations: say "Run Iteration N" (see section 12). Never "fix everything at once".

---

## 0. ROLE AND GROUND RULES

You are a senior product designer + frontend engineer doing a **polish pass** on **Stox**, an educational paper-trading app for Indian markets (NSE/BSE). The product direction, functionality, and brand palette are approved.

**Reference product:** Groww (India's retail broker app). Goal: calm, light, airy, number-first, jargon-free. Take structure, spacing, hierarchy, and interaction patterns from it. **Do NOT copy Groww's logo, name, icons, or copy verbatim.**

**You MUST NOT:**
- Redesign the brand, change the primary palette, or add features.
- Touch business logic, API calls, data fetching, or routes (unless fixing a bug listed here).
- Hardcode colors, spacing, radius, font sizes, or formatting. Use tokens and shared helpers.

**You MUST:**
- Work on ONE iteration at a time (section 12). Stop when its "Done when" list passes.
- Reuse or create shared components so a fix applies everywhere.
- Where this file conflicts with generic design advice, **this file wins**.
- If something is ambiguous, pick the option most consistent with existing screens. Do not invent new patterns.
- At the end of every iteration: update the Progress Tracker (section 13) and append a changelog entry.

---

## 1. WORKFLOW FOR EVERY ITERATION

1. **Read** this file fully, then the iteration you were asked to run.
2. **Audit first (no code changes):** list the violations on the screens in scope, as a table: `Element | Problem | Fix | Severity (Critical/Moderate/Minor)`.
3. **Implement** Critical first, then Moderate, then Minor.
4. **Verify:** run the app, screenshot the touched screens at 360, 768, 1280, 1920px (before and after if possible), and run the keyboard-only and 200%-zoom tests.
5. **Report:** changed files, what was fixed, anything skipped and why, and the updated tracker.

---

## 2. KNOWN BUGS (fix these first, in Iteration 1)

| # | Bug | Fix |
|---|-----|-----|
| B1 | **Collapsed sidebar is broken:** clipped letters (E, S, W, P, S) beside icons, the Activity item shows a stray dot, Screener and Settings share the same icon, and the expanded sidebar shows only Explore and Settings in screenshots. | Collapsed = **icons only** (labels fully hidden), rail 56-64px, tooltip with label on hover/focus. Unique icon per item. Verify the expanded list: Explore, Screener, Watchlist, Portfolio, Activity (rename to **Orders** if it shows order history), then Settings. Sidebar is sticky and full height. |
| B2 | **No timeframe chip is selected** (1D 1W 1M 3M 6M 1Y 3Y 5Y All) and the chart caption says "Intraday closing prices" even for multi-year data. | One chip is always selected (tinted fill, brand text, weight 600). Chart data and caption must match the selected range. Show "Intraday" only for 1D. |
| B3 | **Internal/debug text is shown to users.** | Remove or move into an info tooltip (section 8). |
| B4 | **Zero shown as a gain:** "+0.00%" green with an up arrow; 0.00 P&L in green. | Zero/unchanged = neutral text, no arrow, no "+" sign. |
| B5 | **Names cut off mid-bracket** ("3C IT Solutions and Telecoms (") and inconsistent casing between rows. | Use `displayName()` helper (section 9). |
| B6 | **Filter dropdown menu clips its last item** ("Nifty 500"), is as wide as the page (~950px), and the check mark sits far from its label. | See Dropdown spec (section 6.4). |

---

## 3. DESIGN TOKENS (single source of truth)

Create or update one token file (CSS variables / Tailwind theme). Replace all hardcoded values. **Sample colors from the existing app and Groww reference screenshots; do not guess hex values.** Define semantic tokens:

`--bg`, `--surface`, `--surface-2`, `--border`, `--text`, `--text-muted`, `--brand`, `--brand-contrast`, `--gain`, `--loss`, `--neutral`, `--focus-ring`, plus overlay/shadow tokens.

**Decision:** `--gain` must be its **own token**, separate from `--brand`. Today the same mint means "action", "active nav", and "profit". Brand = actions and active states. Gain/loss = money direction only. Zero = `--neutral`.

**Theme:** keep dark and add/verify a light theme as a token swap (Groww defaults to light). Every rule here must work in both themes. Ask me which should be default; until answered, keep the current default.

### Spacing (4px base, nothing else)
`4, 8, 12, 16, 24, 32, 48`
- Page padding: 16 mobile / 24 tablet / 32 desktop. Content max-width ~1280.
- Between sections: 24-32. Between cards: 16-24. Inside cards between related items: 8-12. Label-to-value: 4.
- Group with space first, borders second.

### Radius (by hierarchy)
6 controls (inputs, buttons, selects) / 12 cards and panels / 16 modals and sheets / full for pills, avatars, logo circles.

### Elevation
- Flat cards: 1px low-contrast border, **no shadow**.
- Floating layers only (dropdowns, popovers, modals, toasts, sheets): shadow.
- Never border + shadow + tinted background on one element. Never a bordered box inside a bordered box.

### Typography (Inter or system-ui fallback)
- Sizes: 12 meta / 14 body / 16 emphasis / 20-24 headings / one extra-large size for portfolio total and stock price only.
- Weights: 400 body / 500 labels / 600 values and headings.
- Page title 24-32px (not 56px). Letter-spacing **no tighter than -0.02em**, and none on uppercase text. (Currently letters touch in "INFOSYS LIMITED".)
- Body line-length max ~72ch. Sentence case. **No ALL-CAPS eyebrows.**
- Minimum 12px for any text. Check muted text contrast.

### Motion
150-200ms ease, only for responses to user action (dropdown open, toast, expand). No page-load fades, no hover lift on non-clickable cards. Respect `prefers-reduced-motion`. Price-tick flash under 400ms, subtle.

---

## 4. GLOBAL SHELL

- **Remove** the secondary status strip under the header ("NSE & BSE · Real market data … Quotes received …"). Replace with one small **market-status chip** next to the search ("Market closed" / "Live") with a tooltip holding the timestamp.
- **Remove** the "Workspace" pill, the "Your workspace" label, the sidebar footer text ("NSE & BSE · Educational investing"), and the footer slogan "Built for curiosity. Grounded in real data."
- **Footer:** one muted line: "Paper trading · No real orders". Show the "No real orders" message **once per page** (not three times).
- **Header:** one title only (no duplicate H1 saying the same thing). Search field 360-480px wide, placeholder "Search stocks, ETFs…", keep `Ctrl K`.
- **Navigation decision:** propose a Groww-style top navbar (logo, tabs, central search, balance/profile) vs the current sidebar. Show a before/after and **wait for my approval** before implementing. Whichever is chosen: on mobile use a bottom tab bar (4-5 items, icon + label).
- Remove all marketing taglines and ALL-CAPS eyebrow labels app-wide ("A universe beyond a shortlist", "SEE THE BIGGER PICTURE", "IDEAS WORTH FOLLOWING", "FIND THE BUSINESSES BEHIND THE NUMBERS", "PORTFOLIO VALUE · INCLUDES CASH", etc.).
- No middle-dot meta strings where a simple label works.
- Keep **one** small "Paper trading" badge near the balance so it's obvious no real orders are placed.
- First view of every screen must be useful data, not a hero or slogan.

---

## 5. COMPONENT RULES

### 5.1 Cards
- Same-row cards: equal height (grid, `align-items: stretch`). Use `repeat(auto-fit, minmax(240px, 1fr))` for stat cards.
- Structure: muted label (12-14) → large value → optional change. Max 3 levels of information.
- Padding 16-20 (compact) or 24 (main). Same card type = same padding everywhere.
- Not every section needs a card; group with whitespace where possible.
- No decorative top borders (the teal line on portfolio stat cards goes).
- Cards are not interactive unless they navigate.

### 5.2 Buttons
- Height 36 (compact) / 40 (default) / 44-48 (main Buy/Sell on mobile). Radius 6-8.
- One primary per section. Secondary = tinted/outlined. Ghost for tertiary.
- States: default, hover, active, focus-visible, disabled, loading. Disable submit while a request is in flight.
- Labels say what happens: "Place buy order", not "Submit".
- Min touch target 44×44 on mobile.

### 5.3 Inputs
- Height 36-40, horizontal padding 12, label above with 6px gap, helper/error below at 12px.
- Inline validation, never an alert box. Real `<label>` for every input.

### 5.4 Dropdown / Select / Combobox
- **Trigger:** compact (160-200px for filters), not full page width.
- **Menu:** `min-width` = trigger, `max-width` 240-280px, item height 36-40, padding 8/12, `max-height` ~320 with scroll and a fade so no item is clipped, 4px offset, shadow.
- Check icon sits right next to the label inside the item (or right-aligned within a narrow menu).
- Flip above the trigger near the viewport edge; never overflow or clip.
- Keyboard: arrows move, Enter selects, Esc closes, type-ahead works. Distinct hover and focus states.
- **Mobile:** open as a bottom sheet with a drag handle, not a tiny popover.

### 5.5 Chips / pills
- Height 32-36, radius full. Selected = tinted fill + brand text; unselected = muted text. One always selected where it's a mode switch (timeframes, Active/Gainers/Losers). Allow deselect for filter presets.

### 5.6 Tables
- Row height: **52-56 for dense data (Screener), 64-72 for airy lists (Explore, Watchlist, Holdings)**. Thin bottom divider, no cell borders. Sticky header on long tables. Row hover highlight. Whole row clickable.
- Numeric columns right-aligned with `tabular-nums`; headers aligned to their columns. Text columns left.
- Sortable headers where it makes sense (click toggles asc/desc, arrow indicator, `aria-sort`).
- Name column: ellipsis plus title tooltip, never wraps to change row height.
- Mobile: two-line list rows or a horizontally scrollable container. Page body never scrolls sideways.
- Missing values: muted "–". If a whole column is "–" for visible rows, explain with a tooltip or hide the column (see Screener).

### 5.7 Modals and sheets
- Desktop: centered, dim overlay, radius 16. Mobile: bottom sheet. Esc and outside click close. Focus is trapped and restored.

### 5.8 Toasts
- Short plain language ("Order placed", "Not enough balance"). Auto-dismiss ~4s. Bottom-right desktop, top on mobile. Support "Undo" where it applies (watchlist removal).

### 5.9 Logo tile
- 36-40px **circle**. Real logo if available; else the first 1-2 letters of the **symbol** (not number-prefix fragments like 20M, 21S, 3BB).

---

## 6. NUMBERS AND TEXT FORMATTING (single helpers, used everywhere)

- `formatCurrency()`: `₹` + Indian grouping via `Intl.NumberFormat('en-IN')` (1,23,456.78), 2 decimals for prices. Never format inline in components.
- `formatChange()`: `+₹37.30 (3.30%)` / `-₹37.30 (3.30%)`; neutral for zero. Sign or arrow plus color (never color alone). Same two shades everywhere.
- `formatVolume()`: Indian grouping; 0 or null → "–".
- `tabular-nums` on every price, quantity, %, and P&L.
- `displayName()`: prefers a clean company name over exchange abbreviations ("Tata Consultancy Services", not "TATA CONSULTANCY SERV LT"), Title Case, consistent "Ltd", no cut-off brackets. Tickers stay UPPERCASE. Used in Explore, Screener, Watchlist, Portfolio, stock page, search.

---

## 7. STATES (every screen)

- **Loading:** skeletons matching the final layout (no layout shift, no bare spinner).
- **Empty:** icon + what's empty + one primary action.
- **Error:** what happened + what to do. No apologies, no vague text.
- **Success:** toast.
- **Stale/unavailable data:** one muted line "Prices as of 21 Oct, 1:15 pm" with an info tooltip for details.

---

## 8. COPY TO REMOVE OR MOVE TO TOOLTIPS

Delete from the visible UI (put detail in an info tooltip if it's truly useful):
- "Snapshot is stale · 8,730 / 8,734 listings priced"
- "Company ratios: 1,518 / 5,657 companies · Missing data stays unavailable while backfill progresses."
- "Missing fields remain unavailable, never zero."
- "Classification: EQ/NORMAL", "Lot size: 1", "Status: active", "Catalogue updated …", "Ratios collected … · Profile collected … · Shared by company ISIN …"
- "Observation: 21 Oct, 10:27 pm IST" on every index card
- "Dual-exchange listings are separate results…" footnote
- "Keep the right perspective", "Market coverage" cards
- Duplicate "Market closed" on every table row (single chip instead)
- Unavailable values: "–" or "Not available" in muted text.

Copy style: plain, short, no jargon. Buttons: Buy, Sell, Add to watchlist, Total returns, Invested. Same action keeps the same name everywhere.

---

## 9. SCREEN SPECS

### 9.1 Explore
- Delete the hero banner and the "Find your next idea" banner. Start with index cards. "Open screener →" becomes a small text link in the section header.
- **Index cards (Nifty, Sensex, BankNifty):** name, value, change `-77.80 (-0.34%)`. Padding 16-20, equal height. Remove the "Observation…" line.
- **Section "Across the market":** title on the left; Active / Gainers / Losers as pill chips beneath; index filter as a **compact dropdown (160-200px)** right-aligned on the same row as the chips.
- **Table:** grid `[name flex][price+change 140 right][bookmark 40]`. Right cell is two lines: price (16/600) over `+37.30 (3.30%)` (13px, gain/loss color). Row 64-72. Second line under the name: ticker only. Remove "Market closed" per row.
- **Right rail (sticky, 320-360px):** keep ONLY the portfolio summary card (value, change, virtual cash, "See portfolio"). Remove "Market coverage" and "Keep the right perspective".
- "View all matching listings" becomes a text link below the table.

### 9.2 Stock detail (most important screen)
- **Header:** Title-Case name 24-28px, subtitle "INFY · NSE" (ISIN moves to details), breadcrumb, "Add to watchlist" button.
- **Price block:** ONE price (32px). ONE change line `+₹37.30 (3.30%)` in gain color with muted "Today". ONE muted line "Market closed · Updated 10:29 pm". **Delete** the duplicate price above the chart (show it in the hover tooltip), the duplicate "+3.30% ₹37.30 today", and the bottom-right change pill.
- **Chart:** 320-380px tall desktop / 240px mobile. Price axis on the right, time axis, crosshair tooltip. Remove the TradingView logo overlay (keep attribution as one muted line in the card footer). Line color follows the period direction. Chips left; Line/Candles segmented control + Volume toggle on the right in the same row.
- **Right column: sticky (top ~88px), 340-380px.** Make it a real **order panel**: Buy/Sell segmented control (Buy green when active, Sell red), Quantity, Price (Market/Limit), "Approx. required" vs "Available", ONE full-width action button, one muted line "Paper trading · Orders execute during market hours". Inline validation; button disabled with a clear reason if quantity is 0 or balance is insufficient.
- **Mobile:** sticky bottom bar with Buy and Sell opening a bottom sheet.
- **Market snapshot:** no subtitle. Add **Day range** and **52-week range** bars with a marker at the current price. Grid `auto-fit minmax(160px, 1fr)` (no orphan item). Hide unavailable fields instead of showing "–".
- **About:** clamp to 4 lines with "Read more", max-width 72ch, sector as a chip. P/E, P/B, ROE, ROCE as stat tiles with tooltip definitions.
- **Listing details:** collapsed section below About, aligned label/value rows (label muted left, value right).

### 9.3 Portfolio
- Title "Portfolio" only (no eyebrow or subtitle). "Trade history" as a ghost button.
- Replace the 4 stat cards with ONE summary card: **Current value (32px)**, then Invested / Unrealised P&L / Realised P&L inline below. No teal top borders, no explainer sentences (info tooltips instead). Zero P&L is neutral, not green.
- **Chart card:** with no data, collapse to 160-200px with a short empty state; with data 280-320px. The footnote becomes a tooltip.
- **Allocation:** card height fits content (`align-items: start`), visible 8px bar track. Hide it entirely when 100% cash.
- **Holdings table:** Company | Market price (1D %) | Returns (₹ and %) | Current (Invested muted underneath). Rows 64, whole row clickable.
- **Empty holdings:** icon + "No holdings yet" + one line + primary button "Explore stocks"; padding 48.

### 9.4 Watchlist
- Constrain content to max-width ~960-1120. Do NOT stretch name and price 900px apart.
- Title "Watchlist" with a muted count chip "3". No eyebrow or subtitle.
- Inline "Search and add stocks" input at the top of the list.
- **Row (64px):** logo + name/ticker left; optional sparkline (80×24, ≥1024px); price and change stacked, right-aligned; a "Buy" ghost button (hover on desktop, always visible on mobile); remove icon with an Undo toast.
- Sorting: Name / Price / 1D change; optional drag to reorder.
- "Discover more listings" becomes a text link directly under the list (16px gap).
- Empty state: "Your watchlist is empty" + primary "Explore stocks".

### 9.5 Screener
- One title (24-28px). No eyebrow, one-line subtitle at most. "Copy view link" becomes an icon button with tooltip.
- **Default exchange = NSE only** (no duplicate BSE/NSE rows). Exchange = small toggle (NSE | BSE | Both). When both are shown, group by company with an exchange badge.
- **Presets** (Gainers, Losers, High volume, Value & profitability): pill chips, one selected at a time, clear selected state, deselectable. Rule text goes into an info tooltip.
- **Filters:** ONE row at desktop: Stock group, Exchange, Listing type, "More filters" (opens a side drawer with numeric and sector filters). Remove the extra "Search the market…" box. Sort moves out of the filters. Filters apply automatically (debounced); drop "Apply filters". "Clear all" is a text link, shown only when filters are active. Active filters appear as removable chips below the row.
- **Results line:** "8,516 results" left; sort control and column settings right. **Default sort: volume descending** (not alphabetical).
- **Table:** sortable headers, sticky header, row 52-56. Columns: Company | Price | 1D change | P/E | P/B | ROE | ROCE | Volume | ☆. Numeric columns right-aligned with `tabular-nums`. Company column min 260px with ellipsis.
- **Missing data:** muted "–". Add a "Has financial data" toggle (ON by default for the Value & profitability preset). Never show a screen of all "–" in the ratio columns without explanation.
- Pagination: "1-50 of 8,516", rows per page (25/50/100), page input.

---

## 10. ACCESSIBILITY BASELINE (WCAG 2.1 AA)

- Text contrast ≥ 4.5:1 (large text 3:1); UI component borders and icons ≥ 3:1. **Measure** muted text and gain/loss colors on both themes; report ratios.
- Visible `:focus-visible` ring on every interactive element; logical tab order; "Skip to content" link stays.
- Every input has a real label. Modals trap focus and close on Esc.
- Gain/loss never conveyed by color alone (sign or arrow too).
- Touch targets ≥ 44×44 on mobile. No horizontal page scroll at 360px.
- Tables use proper header semantics; sortable headers expose `aria-sort`.
- Respect `prefers-reduced-motion`.

---

## 11. RESPONSIVE CHECKS

Test at **360, 768, 1280, 1920**. No overlapping elements, no clipped text. Sidebar becomes a bottom tab bar or drawer on mobile. Tables become stacked rows or scroll containers. Order panel becomes a bottom sheet.

---

## 12. ITERATION PLAN (run one at a time)

Copy-paste the line after each heading to your agent.

### Iteration 1: Bugs, tokens, shared helpers
> Read STOX_UI_POLISH.md. Run Iteration 1 only.

Scope: Section 2 (all bugs), Section 3 (tokens, incl. separate `--gain` token), Section 6 (formatting helpers), Section 8 (remove debug copy), shared components from Section 5 (Button, Input, Select/Dropdown, Chip, Card, Table, Toast, Logo tile).
**Done when:** token file exists and hardcoded values are replaced; helpers `formatCurrency/formatChange/formatVolume/displayName` exist and are used; sidebar bug fixed; timeframe chips show a selected state; no debug strings visible; audit counts (hardcoded colors / off-scale spacing / one-off radii) reported before and after.

### Iteration 2: Global shell
> Read STOX_UI_POLISH.md. Run Iteration 2 only.

Scope: Section 4. Propose the navigation before/after and wait for my approval before changing it.
**Done when:** status strip, "Workspace" pill, taglines, and eyebrows are gone; market-status chip exists; one footer line; header search sized correctly; mobile nav in place.

### Iteration 3: Explore
> Read STOX_UI_POLISH.md. Run Iteration 3 only.

Scope: Section 9.1.
**Done when:** banners removed; compact filter dropdown with a correct menu; two-line price/change cells; row height 64-72; right rail has only the portfolio card.

### Iteration 4: Stock detail and order panel
> Read STOX_UI_POLISH.md. Run Iteration 4 only.

Scope: Section 9.2.
**Done when:** a single price and change block; chart sized with axes and a correct timeframe state; sticky order panel with validation; mobile bottom bar with sheet; range bars added.

### Iteration 5: Portfolio
> Read STOX_UI_POLISH.md. Run Iteration 5 only.

Scope: Section 9.3.
**Done when:** one summary card; empty states collapse correctly; holdings table follows the spec; zero is neutral.

### Iteration 6: Watchlist
> Read STOX_UI_POLISH.md. Run Iteration 6 only.

Scope: Section 9.4.
**Done when:** constrained width; inline add; Buy action per row; Undo toast; empty state.

### Iteration 7: Screener
> Read STOX_UI_POLISH.md. Run Iteration 7 only.

Scope: Section 9.5.
**Done when:** NSE-only default; one-row filters plus drawer; auto-apply; sortable table; "Has financial data" toggle; proper pagination.

### Iteration 8: Mobile, states, accessibility, final QA
> Read STOX_UI_POLISH.md. Run Iteration 8 only.

Scope: Sections 7, 10, 11 across all screens.
**Done when:** every screen has loading, empty, error, and success states; contrast ratios measured and fixed; keyboard-only and 200%-zoom tests pass; 360px has no horizontal scroll; final before/after screenshots delivered.

---

## 13. PROGRESS TRACKER (agent updates this at the end of each iteration)

- [x] Iteration 1: Bugs, tokens, helpers
- [x] Iteration 2: Global shell
- [x] Iteration 3: Explore
- [x] Iteration 4: Stock detail and order panel
- [x] Iteration 5: Portfolio
- [x] Iteration 6: Watchlist
- [x] Iteration 7: Screener
- [x] Iteration 8: Mobile, states, accessibility, QA

### Changelog
<!-- Agent: append one entry per iteration: date, files changed, fixes, skipped items + reason, open questions for me. -->

#### 23 Oct 2026 — Iteration 1

- Fixed B1–B6 through shared tokens/components/helpers: 64px icon-only sidebar with accessible tooltips and distinct icons; Activity renamed Orders; selected timeframe styles; neutral zero changes/P&L; cleaned company names; compact scrolling desktop filters and mobile sheets; removal of section 8 debug copy. Preserved the existing chart range/data/caption relationship.
- Consolidated the existing palette, independent gain/brand tokens, spacing, radii, typography, overlays and floating shadows in `app/globals.css`. Dark is now the default per the user's answer; saved preferences and light mode remain supported.
- Shared formatting is in `lib/stox/format.ts`; legacy formatting exports delegate to it. Updated the shared shell/patterns, screen consumers, and existing primitives under `components/ui/`. Exact files, screenshots, measurements and validation: `docs/ui-polish/iteration-1/README.md` and `changed-files.txt`.
- Audit counts before → after: literal colors outside theme declarations **19 → 0**; off-scale Tailwind padding/margin/gap **97 → 0**; arbitrary radii **29 → 0**. Scan scope/method is recorded with the JSON reports.
- Verification: **34 browser tests passed**, 2 duplicate mobile evidence tests intentionally skipped; **22 formatter/domain tests passed**; TypeScript and ESLint passed. Screens captured at 360/768/1280/1920px, with keyboard and 200% document-zoom checks in both themes. Main muted/gain/loss contrast pairs measured at 4.68:1–10.12:1. Production-build results are recorded in the report.
- Fixed a mobile hydration focus race and positioned mobile toasts below the sticky header during verification. Deferred only the work assigned to Iterations 2–8; no navigation redesign, API/data-fetching changes or trading-logic changes. Open decisions: navigation (Iteration 2) and screener exchange default (Iteration 7).

#### 23 Oct 2026 — Iteration 2

- User approved **top navigation** after reviewing the sidebar baseline and desktop/mobile proposals. Implemented Explore, Screener, Watchlist, Portfolio and Orders tabs, plus the five-tab mobile bottom bar. Settings and authentication remain in the account menu; existing routes are preserved.
- Replaced the status strip with a timestamp-tooltip chip beside the 360–480px desktop search. Live requires a fresh verified live quote and current open-session observation; other states show Market closed or Snapshot. Kept Ctrl K and fixed Escape focus restoration.
- Removed Workspace labels, promotional introductions, eyebrows and redundant metadata. Kept one Paper trading badge beside virtual cash and the sole footer line **Paper trading · No real orders**. Dark remains the default.
- Changed the shell/global styles and page copy consumers, added `lib/stox/shell-status.ts` and its tests, and refreshed browser evidence. Exact files, approval previews, screenshots and verification details: `docs/ui-polish/iteration-2/README.md`.
- Verification: **38 distinct browser cases verified**, with 2 duplicate mobile screenshot matrices intentionally skipped. The full run passed 37 cases; the remaining case was obstructed by Next.js's development indicator and passed after hiding that indicator for E2E only. The final focused run passed 6 cases. **20 targeted unit tests**, TypeScript, ESLint and production build passed. Four-width captures and 200% zoom reflow checks passed; token audit remains **0 / 0 / 0**.
- No API, subscription, authentication-flow or trading-logic changes. Iterations 3–8 remain pending. Hero removal overlaps with later Explore work because section 4 explicitly requires useful data first and no marketing copy. No new open decisions; screener exchange default remains for Iteration 7.

#### 23 Oct 2026 — Iteration 3

- Updated Explore only: compact index cards with point/percentage changes, discovery chips below the heading with a right-aligned 192px stock-group dropdown, stacked price/change cells, ticker-only subtitles, 64px rows and a text link below the results.
- Kept only the 320px portfolio rail and corrected its sticky offset below the approved shell. Table headers also stay below the shell. The shared table layout is opt-in, preserving Watchlist and Screener layouts for their iterations.
- Reused Base UI components and shared number helpers. Added optional combined change/percentage formatting while preserving index units, neutral zero and unavailable values. No derived absolute changes, data-fetching, API, subscription, route or order-logic changes.
- Verification: **40 distinct browser cases verified** (full run: 38 passed, two mobile checks passed on targeted rerun), plus **21 targeted unit tests**; TypeScript, ESLint and the final production build passed. Final Explore/menu/evidence run: **5 passed, 1 duplicate matrix skipped**. The full suite intentionally skips two duplicate mobile screenshot matrices. Four-width screenshots in dark/light and 200% zoom reflow checks passed; audit remains **0 / 0 / 0**.
- The regression run exposed a mobile toast covering header controls; its existing header-offset token now applies. The other mobile failure was the 1500ms chart-cache reload check, which passed in isolation. Detailed results, changed files, audit and before/after evidence: `docs/ui-polish/iteration-3/README.md`.
- Banners/extra rail cards were already absent after earlier iterations. Iterations 4–8 remain pending. No new open questions.

#### 23 Oct 2026 — Iteration 4

- Consolidated stock/index quote hierarchy into one 32px price and change block. Charts now use 360px desktop/240px mobile canvases, right price/time axes with IST labels, hover inspection and footer attribution without the logo overlay. Preserved history intervals, aggregation, cache behavior, baseline calculation and selected-range/data agreement.
- Added a shared paper-order form: sticky 360px desktop panel and mobile Buy/Sell bottom sheet above the approved navigation. Added immediate quantity, cash, holdings, listing, session and quote-freshness validation, retaining existing execution and idempotency contracts.
- Added available day/52-week range bars, compact snapshot metrics, expandable About, ratio definition tooltips and collapsed listing details below About. Exact source files and screenshots: `docs/ui-polish/iteration-4/README.md`.
- Verification: final full browser run **43 passed, 3 duplicate mobile evidence matrices intentionally skipped**; **57 targeted unit tests passed**; TypeScript, ESLint, production build and diff checks passed. Evidence covers 360/768/1280/1920px, both themes, keyboard use and 200% zoom reflow. Token audit remains **0 / 0 / 0**.
- Market orders remain supported. Limit is disabled with an explanation because the current API has no limit-order contract and the master spec forbids new business logic/API features. No brokerage operations or server execution changes were made. Iterations 5–8 remain pending.

#### 23 Oct 2026 — Iteration 5

- Consolidated Portfolio into one Current value summary with Invested, Unrealised P&L and Realised P&L below it. Preserved cash inclusion, signed return formatting, neutral zero and unavailable values; definitions and recording details are keyboard-accessible tooltips.
- Empty history is a 192px card; recorded charts retain a 280px canvas and dynamic loading. Allocation is hidden without holdings, fits content and uses visible 8px tracks with runtime palette tokens.
- Rebuilt holdings as Company / Market price (1D %) / Returns (₹ and %) / Current (Invested beneath), with ticker/exchange, quantity, 64px rows, full-name titles, whole-row stock links, sticky headers and contained scrolling. Empty holdings now have an icon, 48px padding and Explore stocks action. Strongest/weakest information remains as compact text.
- Applied Vercel React Best Practices, Web Design Guidelines, Upstox and shadcn. No API, schema, route, quote-subscription, valuation or trading-logic changes; earlier uncommitted work is preserved. Find-skills was not needed.
- Verification: full browser suite **52 passed, 4 intentionally skipped duplicate mobile evidence matrices**; final allocation/navigation run **2 passed**; **26 relevant unit tests passed**. TypeScript, ESLint, final production build and diff checks passed. Before/after screenshots cover 360/768/1280/1920px in dark/light, with keyboard and 200% viewport-equivalent reflow checks. Measured muted/gain/loss/neutral contrast is **4.68:1–10.12:1**. Token audit remains **0 / 0 / 0**.
- Exact source files, audit, screenshots and validation details: `docs/ui-polish/iteration-5/README.md`. Iterations 6–8 remain pending. No deployment or live-market certification was performed; no new product decisions are required.

#### 23 Oct 2026 — Iteration 6

- Constrained Watchlist to 1040px with a count badge, inline 250ms debounced search, Add/Saved actions, loading/error/empty states and pagination. Saved listings use 64px rows with symbol logos, cleaned names/tickers, stacked quotes, local Name/Price/1D-change sorting, separate Buy/remove actions and a text discovery link.
- Buy opens the existing paper-order form in a desktop right sheet or mobile bottom sheet, preserving validation, submission locks and focus restoration. Buy is visible on hover/focus on desktop and always visible on mobile/touch. Empty Watchlist retains search and offers Explore stocks.
- Added explicit saved-state/notification options to the existing internal watch helper. Removal waits for persistence; one Undo toast restores idempotently, disables pending actions and supports retry. Existing toggle callers and the server request contract are preserved. Saved indices retain point units and cannot open Buy; missing metadata never gets an invented currency unit.
- Verification: **65 distinct browser cases verified** across the full run (**61 passed, 4 failed, 5 duplicate mobile screenshot matrices skipped**) and the corrected-case rerun (**4 passed**). The initial failures were old table selectors for indices and sign-in hydration races; selectors and test hydration waits were corrected. Final rendered-hover contrast checks: **2 passed**. Focused Watchlist run: **13 passed, 1 duplicate matrix skipped**. **30 relevant unit tests**, TypeScript, ESLint, final production build and diff checks passed.
- Captured before/after empty/populated layouts at 360/768/1280/1920px in both themes, order sheets, keyboard flows and 200% viewport-equivalent reflow. Muted/gain/loss/neutral contrast is **4.68:1–10.12:1**; row hover was corrected to the existing card surface after measuring 4.48:1 on the secondary surface. Token audit remains **0 / 0 / 0**.
- Applied Vercel React Best Practices, Web Design Guidelines, Upstox and shadcn; find-skills was not needed. No server API, database, route or order-execution changes. Approved optional sparklines/drag reorder remain omitted. Exact source files, audit, screenshots and results: `docs/ui-polish/iteration-6/README.md`. Iterations 7–8 remain pending. No deployment or real brokerage operations were performed.

### 2026-10-24 — Iteration 7: Screener
- Implemented section 9.5 with confirmed NSE/volume-descending/50-listing defaults, one heading/copy icon, single deselectable preset pills, compact filters, responsive advanced/column sheets and removable chips. Discrete changes apply immediately; valid numeric edits debounce 300ms. Inline validation, cancelled requests/timers, latest-edit refs and stale URL guards preserve input, shared links, reload and Back/Forward. Empty optional parameters resolve to defaults; malformed views offer reset. Copy feedback stays inline to keep the focused mobile trigger usable.
- Added the dense 56px sortable table, sticky headers, 260px company minimum, tabular numbers, local column visibility, independent stock links/bookmarks, missing-ratio explanations and explicit zero-volume display. Both mode groups only the returned page by ISIN/key, preserving separate quotes and listing totals. Added ranges, 25/50/100 sizes and bounded page navigation.
- Extended the existing validated query/server adapter and prepared additive screen_market migration 20261023193000_screener_controls.sql. SQL filters/sorts before pagination, keeps nulls last in either direction, applies deterministic ties and preserves ordered aggregation and permissions. Existing API/Explore defaults and trading/storage/subscription behavior remain preserved. No tables, brokerage calls or execution changes.
- Verification: 141 unit/database tests passed; final Screener database rerun 7 passed; TypeScript, full-project/final touched ESLint, final production build, token audit and diff checks passed. Completed full browser run: 81 passed, 1 chart-cache deadline failure, 6 duplicate mobile matrices skipped. Final targeted run: 18 passed, same chart deadline failure, 1 duplicate matrix skipped; all 17 Screener cases passed. The desktop chart-cache check then passed alone. Thus 82 distinct browser cases were verified across runs, not in one all-green full run.
- Captured before/after at 360/768/1280/1920px in dark/light, responsive filter sheets and clearly labelled 200% viewport-equivalent reflow. Text contrast including hover meets 4.5:1; token audit remains 0 / 0 / 0. Applied Vercel React Best Practices, Web Design Guidelines, Upstox, shadcn and Supabase/Postgres guidance; find-skills was not needed. Exact audit, changed files, screenshots, results and limitations: docs/ui-polish/iteration-7/README.md.
- Hosted migration was not applied: review/apply the concrete migration as a separate deployment step before deploying the dependent app. Physical-device/assistive-technology checks, hosted performance and actual browser-menu zoom remain unverified. Iteration 8 remains deferred; no new product decisions are required.

### 2026-10-24 — Iteration 8: Mobile, states, accessibility and final QA
- Completed the applicable state matrix across Explore, research, Screener, Watchlist, Portfolio, Orders, auth, Settings, search and recovery views. Added screen-shaped skeletons; independent accountStatus/accountError/retryAccount with existing deduplication and owner-generation guards; retained data during refresh failures; actionable empty/search recovery; persistent auth instructions and mutation-only success feedback. Preserved the approved navigation, dark default, subscriptions, account storage, calculations and trading safeguards.
- Added collapsed keyboard-accessible chart data for full stock and Portfolio charts: already-loaded chronological values, 25-row local pagination, unit-aware formatting, range/instrument reset, refresh preservation and bounded pages. Kept dynamic charts, pointer inspection, compact summaries and existing empty geometry. Stabilized the chart-cache regression with held responses while retaining its under-100ms cached selection assertion (38.7ms desktop / 48.3ms mobile in the complete run).
- Finished semantic search links, live result announcements, visible focus, safe toast placement, 44px mobile controls, local sticky/scrolling tables, reduced motion and semantic contrast fixes. Measured text minimum 4.53:1, essential borders/icons 4.56:1, focus outlines 4.89:1; primary and overlay reports have zero contrast failures. Token audit remains 0 / 0 / 0, with root app views added to the documented scan scope.
- Verification: 143 unit/local database tests passed; complete browser regression 101 passed and 9 intentional skips. A final small Watchlist empty-search reset/focus and result-announcement addition followed that full run; final affected browser verification then passed 8 cases with 2 intentional skips after a fresh successful production build. Final TypeScript, full ESLint, builds, token audit and diff checks passed. Builds and final browser runs were separate. Earlier failures and reruns are retained accurately in docs/ui-polish/iteration-8/README.md.
- Evidence: 80 before and 80 after primary captures at 360/768/1280/1920px, dark/light; 44 transient/overlay, 32 viewport-equivalent reflow and 4 global-error captures, plus preserved prior-iteration evidence and fresh regression captures. Audit, matrix, guidelines review, measurements, changed files, logs, manifest, limitations and final definition-of-done assessment are under docs/ui-polish/iteration-8/.
- Automated acceptance uses 640x500 CSS viewport reflow equivalent to 1280x1000 at 200%; actual browser-menu zoom, physical devices, screen readers and hosted performance remain manual follow-ups. No WCAG certification or fresh Groww comparison is claimed. No iteration 8 API/schema/route/SDK/execution changes or hosted migration were made; iteration 7's reviewed migration remains a separate deployment prerequisite. Applied the requested Vercel, design, Upstox and shadcn guidance, plus Supabase auth guidance; find-skills was not needed. No new product decisions.

### Open decisions for me
- [x] Default theme: **Dark** (selected by user on 23 Oct 2026; saved user preferences remain respected).
- [x] Navigation: **Top navbar** (approved by user on 23 Oct 2026; five-tab bottom navigation on mobile).
- [x] Screener defaults: **NSE, volume descending, 50 listings per page** (confirmed in the approved Iteration 7 plan).

---

## 14. FINAL DEFINITION OF DONE

- No hardcoded colors, off-scale spacing, or one-off radii remain.
- One formatter set and one `displayName()` used everywhere.
- No debug or marketing copy visible; "No real orders" appears once per page.
- Every list and table follows the row-height, alignment, and `tabular-nums` rules.
- Every dropdown follows section 5.4 on desktop and mobile.
- Every screen has all four states and passes the accessibility baseline at all four breakpoints.
- The app, side by side with Groww screenshots, shares the same structure, spacing rhythm, and hierarchy without copying their brand assets.

### Final assessment — 24 October 2026

Iteration 8 automated acceptance is complete under the approved verification boundary. See `docs/ui-polish/iteration-8/definition-of-done.md` for each criterion and its scope, and `manual-follow-ups.md` for actual browser zoom, devices, assistive technology and deployment prerequisites. This is not an application-wide WCAG certification or a claim that manual checks have passed.
