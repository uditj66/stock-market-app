# Explore ranking cache and loading waterfall — 27 October 2026

## Cause and changes

The old client waited for ranking status, fetched a generation-pinned bundle, and only then mounted the sparklines that restore their own chart cache. Ranking state remembered just one stock-group/sort selection. A chart being cached therefore did not prevent a blank ranking section on reload or when returning to a selection.

Explore now starts the ranking request without waiting for the status request. The server resolves the latest published generation when `generationId` is omitted; explicit generation reads retain their existing contract. If nothing has been published, a successful response contains the status and null `active`, `movers`, and `etfs` sections (`RankingResponse`). Ranking and status responses include Server-Timing headers.

A shared client resource keeps a separate bundle per stock group and sort. It restores public IndexedDB data independently of network requests and publishes each bundle atomically. The public store retains at most 24 ranking selections for seven days, independently of the existing history limits. Saved generation IDs and timestamps are preserved. Schema validation rejects malformed and mixed-generation data; late hydration and older publications cannot overwrite newer responses. Concurrent consumers share requests; a 410 retries against the latest publication once. Unchanged status generations do not refetch verified bundles. Refresh errors preserve usable rows and charts.

Saved rows immediately mount the existing independent chart-cache subscribers. Chart queue concurrency, retries, daily-change colours, and stock-detail behavior are unchanged. Skeletons appear only without a usable selected bundle and use six table-shaped rows. The per-sparkline `Cached` caption and separate-refresh footer are removed; chart timestamps remain in accessible descriptions and SVG titles.

## Verification

Unit coverage includes immediate latest requests despite blocked storage reads, shared requests, unchanged generations, separate selections, atomic generation advancement, late hydration, invalid/expired/future cache entries, blocked storage, retained data on failure, 410 recovery, empty publications, older-response protection, storage bounds, and route contracts.

Browser coverage holds ranking-status, ranking, and history responses while reloading a warmed selection. All six rows/charts must render before those requests resolve, without loading placeholders or cache captions. Releasing the requests as failures must preserve the charts. Additional checks cover returning selections without another ranking fetch, empty publications, existing stock-detail cache behavior, colours, queued cancellations, and responsive discovery layouts.

The cache reload test attaches `cache-render-timings.json` with local fixture DOM-insertion timings sampled using requestAnimationFrame. These are individual development-server observations, not production latency or verified paint times.

Final checks: 248 unit tests passed; 35 distinct desktop/mobile browser cases passed across the broad run and targeted fixture correction, with one intentional mobile skip for desktop-only screenshot evidence. Lint, TypeScript, and the production build passed. Desktop/mobile restored-chart screenshots were inspected. The legacy empty/loading test now mocks the ranking bundle endpoint and verifies that saved empty results remain available during a pending refresh.

Single local fixture samples, measured from navigation start (including development-page hydration):

| Browser | Cold rows | Cold six charts | Saved rows, all requests held | Saved six charts, all requests held |
| --- | ---: | ---: | ---: | ---: |
| Desktop | 1596 ms | 1766 ms | 1402 ms | 1594 ms |
| Mobile emulation | 1632 ms | 2069 ms | 1226 ms | 1418 ms |

The saved charts appeared about 192 ms after saved rows in these samples without any ranking/history response completing. These measurements verify removal of the network dependency on repeat visits; they do not establish a production speed target. Returning-selection browser checks also confirmed reuse without another ranking fetch.

## Production measurements

After deploying this change, run:

```powershell
node scripts/measure-explore-sparklines.mjs test-results/explore-ranking-cache/deployed-after.json
```

Set `STOX_MEASURE_URL` to measure another deployment. The script compares a cold visit, a cached reload, and returning from Gainers to Losers. It records time to rows, time to all six charts, rows-to-charts delay, and ranking/status/history request durations and Server-Timing values. Returning-selection timing includes the click and navigation. Fresh contexts must be used for independent cold samples. Cache availability depends on browser storage being available and retained.

No production latency measurement or deployment was performed as part of this local implementation. No database migration is required.
