# Stox UI polish — Iteration 4: Stock detail and paper order panel

Date: 23 October 2026. Scope: section 9.2 only. Dark default, approved navigation, Explore layout, data providers, chart intervals and paper-trading safeguards are preserved. Iterations 5–8 remain pending.

## Audit before implementation

| Element | Problem | Fix | Severity |
| --- | --- | --- | --- |
| Order entry | Two launch buttons lead to a separate dialog; no balance/holding validation before submit | Shared inline desktop panel and mobile sheet, with immediate quantity/balance/holding/session/freshness feedback | Critical |
| Quote hierarchy | Price and changes repeated in header, chart summary and baseline overlay | One 32px quote block, one signed change line and one quote-status/timestamp line; historical inspection stays in the chart tooltip | Moderate |
| Chart | Oversized height, hidden axes, logo overlay, split controls | 360px desktop/240px mobile canvas, right price/time axes with IST labels, footer attribution and compact controls | Moderate |
| Snapshot | Fixed columns and unavailable fields; no range markers | Available metrics and day/52-week range bars, with current-price marker when valid | Moderate |
| About | Unbounded description, unexplained ratios | Four-line clamp with Read more/less, sector badge and ratio definition tooltips | Moderate |
| Listing details | Separate right-rail card | Collapsed Base UI disclosure below About, aligned labels and values | Minor |

## Implemented

- One primary quote value and combined signed change/percentage line with Today. Index values remain points; stocks/ETFs remain rupees. Missing values stay unavailable and zero remains neutral. Existing quote/cache status and observation timestamps remain visible without a second price block.
- Chart height uses shared CSS tokens: 360px desktop/tablet, 240px mobile. Enabled right price and time axes, crosshair inspection, and explicit Asia/Kolkata time formatting. Removed the TradingView logo overlay through the documented library option and retained the existing linked copyright/attribution line.
- Removed the extra line-price summary and baseline change badge. The baseline price line, range-start/previous-close calculation, OHLC inspection for candles, range captions, cache states, interval selection, volume and line direction are preserved. Selected range still follows displayed data during delayed or failed requests.
- Desktop uses a 360px sticky paper-order panel, offset below the current shell. Mobile uses Buy/Sell actions above the existing bottom navigation and a Base UI bottom sheet with trapped/restored focus. Tablet places the same inline form below research content.
- One shared form provides Buy/Sell modes, quantity, Market price mode, approximate required cash/proceeds, cash available and one action button. Invalid whole-share quantities, insufficient cash, insufficient holdings, restricted listings, closed/unavailable sessions and stale/unverified quotes disable submission with a reason. Pending submissions retain the existing idempotency and provider/server execution flow.
- Day and 52-week ranges render only when valid endpoints are available. A marker is displayed only when the current price lies within the observed range. Missing endpoints are not invented. High/low labels are omitted from the metric grid when already shown by the day-range endpoints, leaving a compact auto-fit layout.
- About uses a sector badge, four-line description clamp, Read more/less and keyboard/focus-accessible P/E, P/B, ROE and ROCE definitions. Listing details use the installed Base UI Collapsible primitive with Exchange, Type and ISIN rows below About.

## Market/Limit boundary

The existing paper-trading API accepts instrument, side, quantity and idempotency ID. It executes using the server-verified market price and has no limit-price or pending-order contract. The spec also forbids new business logic/API features. **Market remains supported; Limit is visible but disabled with an explanation.** No limit-order engine, new endpoint, brokerage operation or simulated unsupported submission was added.

Client-side checks improve feedback; the server remains authoritative for account balances, tradable instruments, session, fresh quotes and execution price. Orders continue to use the existing educational paper account. No real Upstox transaction was performed.

## Skills and implementation boundaries

Applied Vercel React Best Practices, Web Design Guidelines, shadcn and Upstox skills; find-skills was not needed. The installed Next.js client-component guide was read before editing. Charts remain dynamically imported/memoized; order state lives in its own component, so editing quantity/opening a sheet does not reset the chart. Existing Base UI components and shared formatting are reused; no dependencies were added.

The shadcn CLI docs lookup hit registry DNS failure; the official [Sheet documentation](https://ui.shadcn.com/docs/components/base/sheet), installed components and Base UI types were used. The [Lightweight Charts layout documentation](https://tradingview.github.io/lightweight-charts/docs/api/interfaces/LayoutOptions) documents the logo option. Reviewed the [current Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md).

No API handlers, route definitions, data-fetching contracts, market subscriptions, chart aggregation, database schema or server order-execution logic changed. Earlier uncommitted work is preserved.

## Changed files

- `components/stox/stock-page.tsx`: quote hierarchy, chart controls, composition of the order panel and research sections.
- `components/stox/order-panel.tsx`: shared form, sticky desktop panel and mobile order sheet.
- `components/stox/stock-insights.tsx`: range bars, available snapshot metrics, About and collapsible details.
- `components/stox/candle-chart.tsx`: axes, IST labels, chart sizing, tooltip-only line values and attribution presentation.
- `app/globals.css`: stock layout and dimension tokens, order states, responsive actions/sheet, range bars and ratio tiles.
- `tests/browser/app.spec.ts`: updated flows/assertions for the specified UI, order safeguards, disclosures and evidence. Range verification accepts prefetched responses while still asserting requested intervals and displayed selection.
- `STOX_UI_POLISH.md` and this folder: tracking, audit and screenshots.

## Evidence

Before images are copied from validated Iteration 3 final stock screenshots. After images use deterministic market/account fixtures, not live-market verification.

| Width | Before | Stock after | Authenticated dark | Authenticated light | Order view |
| --- | --- | --- | --- | --- | --- |
| 360 | [Before](before-stock-360.png) | [After](after-stock-360.png) | [Dark](authenticated-stock-dark-360.png) | [Light](authenticated-stock-light-360.png) | [Mobile sheet](order-dark-360.png) |
| 768 | [Before](before-stock-768.png) | [After](after-stock-768.png) | [Dark](authenticated-stock-dark-768.png) | [Light](authenticated-stock-light-768.png) | [Inline form](order-dark-768.png) |
| 1280 | [Before](before-stock-1280.png) | [After](after-stock-1280.png) | [Dark](authenticated-stock-dark-1280.png) | [Light](authenticated-stock-light-1280.png) | [Desktop panel](order-dark-1280.png) |
| 1920 | [Before](before-stock-1920.png) | [After](after-stock-1920.png) | [Dark](authenticated-stock-dark-1920.png) | [Light](authenticated-stock-light-1920.png) | [Desktop panel](order-dark-1920.png) |

The order-validation screenshots use fixture 52-week endpoints to verify both bars; ordinary fixture screenshots correctly omit unavailable 52-week data. Light order views, disclosure/validation evidence, other-screen compatibility captures and both-theme zoom-reflow images are also retained. Mobile fixed controls appear at the first viewport's bottom in full-page captures; document content continues below them.

The 200% check models a 1280×1000 browser at 200% through its resulting 640×500 CSS viewport. It verifies reflow/overflow rather than automating the browser zoom menu or OS magnification.

## Verification

- Final full browser suite: **43 passed, 3 intentionally skipped duplicate mobile evidence matrices**. All runnable cases passed in one final run. Earlier interrupted/development runs are superseded by this result.
- **57 unit tests passed** across chart history/inspection/resource caching, live candles, quote state, formatting and shell status.
- **TypeScript, full-project ESLint, production build and diff checks passed.** No deployment was performed.
- Verified desktop/mobile buy and sell flows, quantity/balance/holding restrictions, closed sessions and stale quotes, sheet Escape/focus restoration, keyboard disclosures and ratio tooltips, range-marker positions, chart intervals/cache/error states, four-width overflow checks and both-theme 200% zoom reflow.
- Browser range verification now records valid prefetched responses rather than requiring a redundant network request on every selection. The order helper waits for responsive controls before acting, and sheet screenshots wait for full opacity.

The token audit remains **0 → 0** for literal colors outside tokens, off-scale Tailwind spacing and arbitrary radii: [before](audit-before.json), [after](audit-after.json). Scan scope/exclusions are included in the JSON; dynamic range/chart geometry is not spacing.

## Deferred

Portfolio consolidation (5), Watchlist redesign (6), Screener defaults/filters (7) and comprehensive state/accessibility certification (8) remain pending. Unsupported limit execution is intentionally excluded under the master spec's business-logic boundary. No new product decision is required to finish the supported market-order UI.
