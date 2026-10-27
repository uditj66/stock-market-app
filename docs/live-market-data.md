# Live market data deployment

## Reliability update

Discovery rankings now use the Supabase Cron collector described in [Shared discovery rankings](shared-rankings.md). When enabled, it supersedes the browser-triggered snapshot recovery below and publishes one shared generation every 30 seconds during confirmed sessions. Stock charts and detail quotes retain this service's streaming path.

Discovery snapshot recovery also runs in the feed service while an authenticated browser is connected. It checks publication age once a minute and starts the existing snapshot runner when the latest publication is at least 15 minutes old. Collection takes several minutes; this is not a live ranking of the whole market. The runner keeps provider session guards, shared API budgets and database leases, so GitHub and the service cannot collect concurrently. GitHub Actions remains the unattended fallback; its schedule can be delayed or dropped and must not be treated as a freshness guarantee. Idle/sleeping services do not refresh snapshots. Deploy the updated feed Docker image (which now includes `scripts/`) to activate recovery. `/health.snapshotRefresh` reports the last checked publication, running state and a sanitized failure code. Explore explicitly flags delayed snapshot rankings during open sessions and uses the live timestamp consistently for live movers.

The browser now shares one authenticated socket across page components. The initial token handshake is unchanged; authenticated `type: "update"` messages replace keys/universe/sort without reconnecting. Deploy the compatible feed server before the browser code. `/health` reports `protocol: 2` when that server is ready.

The service has one upstream reconnect timer, stops retrying missing/expired provider credentials, caches membership resolution for five minutes, recalculates rankings only when relevant values change, and sends unchanged-status heartbeats every 15 seconds instead of a full result every second. It distinguishes transport heartbeat, market-message time and quote observation time. Health counters report upstream connections, outgoing messages and ranking calculations without exposing credentials.

Provider session timings determine intraday buckets and snapshot collection windows, including special sessions. Missing timings disable live aggregation rather than guessing market hours. Completed historical bars are protected from older live observations; interval volume requires contiguous, deduplicated minutes. Ordinary latest-bar changes use the chart library's incremental update API.

The additive `market_reliability` migration introduces owner-scoped cache leases and a combined conservative API budget (50 requests/minute, of which at most 40 are background work). Old cache interfaces remain available during rollout. Account token refreshes preserve same-user state; stale/incomplete quotes do not create new current-valued portfolio snapshots.

Verification evidence: shared-client tests combine provider, ranking and chart consumers into one socket and change subscriptions without reconnecting; ten unchanged heartbeat frames produce zero subscriber notifications. Desktop/mobile tests navigate between Explore and a stock chart on one socket. Chart tests require incremental updates for a changed last bar and a replacement for an earlier-bar correction. These are controlled test measurements, not production latency guarantees.

Existing Supabase advisory: leaked-password protection is disabled. This update does not change account-wide password policy. See https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection . Backend-only market tables intentionally have RLS enabled without client policies.

The chart and stock-group filters work without the live service. Snapshot rankings retain their publication time. Live mode defaults off; enabling it requires rebuilding the web app with the public flags below.

## Already applied

The `market_universes` migration and initial official memberships have been applied to the configured Stock Market app Supabase project. The daily GitHub workflow is configured to run `npm run sync:universes` once this change is pushed; it requires the existing Supabase repository secrets. Each replacement is atomic and failed downloads retain prior memberships.

Nifty uses official constituent CSVs, cap groups use the latest dated AMFI workbook, and Sensex uses BSE's code-16 constituent API mapped through the official Upstox BSE instrument master to ISIN. Source dates and URLs are retained in `market_universe_sources`.

## Free testing deployment (Render)

Use the repository-root `render.yaml` Blueprint. It explicitly selects `plan: free` and runs the same Docker service, retaining Supabase as the database. No paid Railway provisioning is required.

Connect the repository to Render, create a Blueprint from `render.yaml`, and provide the server variables listed below. Set the web app's `NEXT_PUBLIC_LIVE_FEED_URL` to the resulting `wss://...onrender.com` URL. Start with the feature flag off and perform the acceptance checks before rebuilding with it enabled.

Render's free service sleeps after 15 minutes with no inbound HTTP requests or WebSocket messages, and waking can take about a minute. During that time, the app uses snapshot rankings and reconnects with backoff. Free service hours, build minutes and bandwidth have monthly limits; a data-heavy feed can also hit Render's service-initiated traffic threshold. For a strict zero-spend trial, do not add a payment method: excess bandwidth is suspended instead of billed. See https://render.com/docs/free . Free hosting is for evaluation, with no always-on availability guarantee.

The service streams only requested groups and instruments. It does not generate fake traffic to bypass host sleep policies. After the last browser disconnects it closes the upstream socket and releases all subscriptions. The app resumes from a fresh provider snapshot and historical candle reconciliation after wakeup.

For completely local testing, run the app and `npm run live:feed` on your laptop, using `ws://localhost:8080` as the feed URL. The laptop must remain on. To test a deployed web app against a local service, a temporary Cloudflare Tunnel can provide a `wss://` endpoint; its URL changes on restart. See https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/ .

## Optional paid Railway service

1. The user chose free testing for now. Railway is an optional future upgrade, subject to a separate budget decision. It advertises Hobby at a $5 monthly minimum, with additional resource usage billed separately: https://railway.com/pricing . No service has been provisioned by this change.
2. Deploy this repository with repository-root build context and config file `services/live-feed/railway.toml`. Keep exactly one replica; disable sleeping/serverless mode. The Dockerfile uses Node 22 and starts `services/live-feed/server.ts`.
3. Set server-only variables: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `UPSTOX_ACCESS_TOKEN`, optional `UPSTOX_TOKEN_EXPIRY`, `LIVE_FEED_OWNER_ID` (your Supabase user UUID), and `LIVE_FEED_ALLOWED_ORIGIN` (the exact web-app origin). Never publish the service-role or Upstox token. Rotate expired provider credentials and restart the service.
4. Set `LIVE_FEED_FULL_LIMIT` to the verified available full-mode allowance, at most 2000. Reserve room if other apps share the Upstox account. This implementation uses one full-mode upstream connection for volume and OHLC, not LTPC's larger allowance.
5. Enable Railway HTTPS and obtain its `wss://` URL. `/health` reports process health and upstream heartbeat. A disconnected upstream does not make process health fail, so add an alert on `connected=false` during the trading session.
6. Start with `NEXT_PUBLIC_LIVE_FEED_ENABLED=false` on the web app. Set `NEXT_PUBLIC_LIVE_FEED_URL=wss://...` and test locally with the flag enabled and the matching allowed origin before enabling production.

## Acceptance before enabling

- Sign in as the configured owner; other users and other origins must fail authentication. No token appears in a URL or log.
- During an open NSE/BSE session, verify every selected-group member is covered before the UI says Live. Compare the same exchange listing with Upstox, recording provider timestamp, receive time and visible delivery latency. There is no guaranteed zero latency.
- Check tick prices, one-minute OHLC, five-minute aggregation, volume, and the closing price used for daily percentage changes. Close/reopen the provider connection and confirm historical candles reconcile without duplicate bars.
- Test browser reconnect, provider credential expiry, a service restart, exchange closure and subscription capacity. Oversized or incompletely mapped groups must retain timestamped snapshot rankings. Small cap and All stocks normally exceed the conservative full-mode allowance.
- Keep one browser tab open while switching groups and intervals. Confirm subscription removal, stable zoom during updates and the 1-second ranking limit.
- After verification, rebuild/redeploy the web app with `NEXT_PUBLIC_LIVE_FEED_ENABLED=true`. To roll back, set it false and rebuild; charts, filters and snapshot discovery remain available.

Live feeds require a valid Supabase session. The service verifies the user with Supabase and permits only `LIVE_FEED_OWNER_ID`. User session expiry requires refresh/re-authentication. REST quote polling is suspended while the provider store has an active complete live connection and resumes on disconnect. Historical candles reconcile every minute and after reconnect.

## Local commands

```sh
npm run sync:universes -- --dry-run
npm run sync:universes
npm run live:feed
docker build -f services/live-feed/Dockerfile -t stox-live-feed .
```

The chart attribution follows the upstream NOTICE in `services/live-feed/NOTICE`. Portfolio performance charts remain on Recharts.
