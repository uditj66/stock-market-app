# Sensex production latency baseline

Measured on 26 October 2026 at approximately 22:07–22:08 IST, before the local changes below.

Page: https://stock-market-app-lyart-chi.vercel.app/stocks/BSE_INDEX%7CSENSEX

Two headless Chromium navigations used the same fresh browser context (initial visit, then reload). These are individual observations without CPU or network throttling, not percentile benchmarks or chart-paint measurements.

| Observation | Initial visit | Reload |
| --- | ---: | ---: |
| History request start after navigation | 1,680 ms | 884 ms |
| History request duration | 1,720 ms | 1,416 ms |
| History server duration | 1,376 ms | 951 ms |
| History cache response | fresh | fresh |
| Metadata-only request duration | 607 ms | 535 ms |
| Research request duration | 926 ms | 954 ms |
| Quote request duration | 6,619 ms | 4,132 ms |

History returned 375 candles in each browser run. No page errors were emitted. Separate HTTP samples returned `bom1::iad1` Vercel request IDs. The matching Supabase project, verified against the locally configured project hostname, reports `ap-south-1` (Mumbai).

## Prepared changes

- Configure Vercel functions for `bom1`, colocating them with the existing database. This takes effect on a subsequent deployment.
- Fetch quotes and NSE/BSE session status concurrently after instrument validation, removing an unnecessary request waterfall while preserving the response contract.

## Follow-up validation

After deployment, confirm function-region headers and repeat initial visits, reloads, and range selections. Measure first chart paint separately from request completion, and compare multiple samples. Region placement is a confirmed mismatch; the size of any improvement is unverified until deployed.

The test used the public guest page after market hours. It did not measure authenticated account polling, order execution, or live-session quote freshness. No orders, account data, or production configuration were changed. Normal market GET requests may refresh server caches.
