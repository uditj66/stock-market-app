# Chart startup follow-up

The Mumbai deployment was measured on 26 October 2026 using five fresh Chromium contexts: Sensex, Nifty 50, Bank Nifty, Reliance, and HDFC Bank. The public guest flow exercised 1D initial load, 1W, 1M, return to 1D, and return to 1W.

## Findings

- Public history requests took 150–347 ms in these samples.
- The chart canvas mounted 1,146–1,760 ms after navigation.
- Initial compressed JavaScript was 461,918 bytes on the deployed version.
- Previously loaded range data became ready in 11–33 ms without fetching its history again.
- No browser page errors occurred.

The shared workspace eagerly imported Explore, Screener, account screens, sign-in, and settings even when visiting a stock. The change loads those screens through `next/dynamic`, using the existing loading skeletons while a screen bundle arrives. Stock research, chart caching, market subscriptions, account state, and order handling retain their current implementations. Search stays eagerly available.

## Local production comparison

| Initial chart JavaScript | Bytes |
| --- | ---: |
| Before | 448,338 |
| After | 415,498 |
| Reduction | 32,840 (7.3%) |

All five instrument pages showed the same payload reduction. Local builds differ from the hosted build, so only the two local builds are compared here. The raw results include individual request and rendering-opportunity timings. Builds and browser checks ran on the same machine, with varying network/cache conditions; these samples do not establish a percentile startup-time improvement.

The measurement script observes canvas insertion and two animation frames after it, or after range data readiness. This indicates an opportunity to render, not a verified first-paint timestamp. Testing was after market hours and did not validate live quote freshness or real-time execution.

## Verification

- Production build and its TypeScript check passed.
- Targeted ESLint passed.
- 29 chart unit tests passed.
- 16 desktop/mobile browser checks passed: chart ranges/hover/volume/unavailable states; persistent chart caching; storage unavailability; index layouts; theme keyboard shortcut; search-to-stock navigation; sign-in recovery; and navigation through the other screens.

## Repeat measurements

```powershell
node scripts/measure-chart-loading.mjs docs/performance/chart-loading-deployed-after-2026-10-26.json
```

Set `STOX_MEASURE_URL` to a local production server URL to compare local builds. Pass instrument keys as additional arguments to restrict the run. The script uses isolated guest contexts and performs no account mutations. Normal market reads can refresh server caches.
