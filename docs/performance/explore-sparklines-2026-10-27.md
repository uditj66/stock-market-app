# Explore sparkline loading and daily colours

Top movers previously coloured each sparkline using its first-to-last candle movement, while the adjacent daily change used the quote/snapshot's daily movement. A recovering stock could therefore show a green chart beside a negative daily return. The sparkline also waited for the full history refresh/retry cycle before displaying any data, and each of those cycles occupied one of three queue slots.

## Changes

- The table passes its resolved daily direction to the sparkline: quote change amount, quote percentage, then snapshot percentage. The existing direction helper handles missing/unchanged values. Chart geometry is unchanged.
- Sparklines subscribe to shared chart snapshots. A deduplicated hydration method restores all displayed histories independently of network scheduling, so cached data can render before a refresh finishes.
- Persisted data displays a compact dated cache caption and full accessible/tooltip timestamp. A restored cache revalidates even when its original response TTL has not expired; a confirmed fresh in-memory response still follows its existing TTL.
- History starts within 600 pixels of the viewport. A shared queue limits individual HTTP attempts, including JSON parsing, to three. Retry waits no longer occupy these slots. Queued work from unmounted rows is skipped unless another subscriber still needs it.
- Existing cache validation, seven-day retention, request deduplication, retry limits, stock-detail intervals/baselines, and paper-order safeguards remain in place. No API/database/dependency changes were needed.

## Validation

- Production build and its TypeScript check passed.
- Targeted ESLint passed.
- 39 focused chart/discovery unit tests passed, including hydration deduplication, race protection, blocked storage, six first responses preceding retries, concurrency through response parsing, queued cancellation, and shared consumers.
- Final desktop/mobile browser run: 17 passed, one intentionally skipped desktop-only evidence test on mobile. Coverage includes daily colours despite opposite chart slopes; quote-only recolouring without history requests; persisted data during pending and failed refreshes; stale first responses; universe changes; unavailable data; existing stock-detail range/cache behaviour; and responsive Explore layouts.
- Desktop and mobile cached-chart screenshots were visually inspected. Test artifacts are under `test-results/sparklines-final/` and are not committed.

## Production measurements

Run the following before and after deployment with separate output files:

```powershell
node scripts/measure-explore-sparklines.mjs test-results/sparklines-final/deployed-after.json
```

The script creates a fresh guest browser context, measures the Losers tab, then reloads using its persisted public chart cache. It reports row-to-six-SVG timing, each chart's direction beside the displayed daily direction, and history requests. SVG insertion is not a verified paint timestamp, and individual runs are not percentile benchmarks. Cached availability is the immediate-render guarantee; cold visits still need real historical data. No account mutations are performed, though market reads can refresh server caches.
