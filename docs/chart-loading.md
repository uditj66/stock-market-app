# Chart loading and cache behavior

Chart history uses a dedicated browser resource. Canonical listing pages start history,
instrument metadata, and the lazy chart import together; fundamentals do not block them.
Resources are keyed by instrument, range, effective interval, format and version. Socket
reconnects revalidate that resource instead of clearing its displayed candles.

Previously visited ranges appear from memory immediately. While a new range loads, its
button is pending and the old chart keeps its old range label and calculations. Errors
retain the old chart with a retry action. Hover/focus warms one request after 150 ms;
foreground selections take priority over speculative work.

IndexedDB stores public metadata, quotes, and candles across reloads and tabs. History
is limited to 24 entries/10 MB; quotes and instruments each retain up to 50 entries.
All persisted records expire after seven days. A separate small metadata store handles
LRU eviction without scanning candle payloads on each quote write. Storage failures
fall back to ordinary network loading. No account, token, holding or order is persisted.

Restored quotes retain provider timestamps, are marked cached, lose live delivery and
verification flags, and cannot pass `isCurrentQuote`. The server still validates orders.

## Server cache and rollout

Apply `20261021163000_chart_history_cache.sql` before deploying the application. The
new `claim_chart_history` function is restricted to `service_role`; legacy cache RPCs
remain unchanged. Version 6 keys survive midnight. Timed ranges are fresh for 60 seconds
and daily/grouped ranges for one hour. Cached data older than seven days is not served.

A stale response returns immediately and `after()` runs one owned refresh using the
shared provider budget, a 30-second deadline, and a 60-second lease. No-payload requests
fetch in the foreground; competing owners receive a retryable response. Background
failures retain the prior cache. The history route has a 60-second execution limit.

Responses keep the existing data/session fields and add `cacheUpdatedAt`, `lastCandleAt`,
`cacheState`, and optional `retryAfterMs`. Transient responses are retried at most three
times; authentication and validation failures are not retried. Stale responses are also
checked at most three more times, then normal polling resumes.

## Measuring

Inspect `Server-Timing: history` and `X-Chart-Cache` on history requests. Browser
performance entries `stox:chart-history` and `stox:chart-selection` measure requests and
range selection through the committed chart render. The delayed-network browser test
requires cached selections under 100 ms and covers reloads, new tabs and storage failure.

Controlled tests measured cached selections at about 23 ms desktop/17 ms mobile.
A runtime smoke test using the configured real services measured warm cache reads at
54–66 ms, excluding browser/network transport to the deployed site. These are samples,
not production latency guarantees. Repeat cold/warm/range checks on the Vercel site
after application deployment. Redis is not required by this implementation.
