# Paper order rollout

## Current verification — 25 October 2026

- Both migrations are applied to the connected Stock Market app Supabase project. A post-migration query confirmed all three existing trades were backfilled, order RLS is enabled, browser roles cannot invoke submission/cancellation RPCs, and the account RPC returns an orders array. Required limit/fill price constraints were verified separately.
- All 166 unit/database tests pass across 28 files, applying the complete migration sequence. All 20 targeted desktop/mobile browser checks pass in the final serial run, including price entry, limit buying/selling, cancellation, delayed-response rollback, stale account reads, sign-out races, retry IDs, Undo, and keyboard navigation. Controlled watchlist feedback is asserted below 100 ms.
- Local validation is complete; UI/API and matcher deployments must be verified independently in the sequence below. Open-session background execution and deployed latency remain unverified. Existing Render free-tier hosting has no always-on guarantee; the implementation does not change billing.
- Matcher commit `e6d69e0` was pushed first. The deployed service published a fresh `paper-execution:v1` database heartbeat with `state: idle`, zero pending orders, and zero failures before the UI/API rollout.

## Deployment sequence

1. Apply `supabase/migrations/20261025143052_persistent_paper_orders.sql` followed by `20261025144057_paper_order_constraints.sql` using the Supabase migration workflow. These filenames match the applied Supabase migration versions. The migrations preserve trades, backfill their filled order records, add reservations derived from open orders, and route the previous market RPC through reservation checks. Do not remove the compatibility wrapper while older deployments exist.
2. Deploy the feed service from `services/live-feed/Dockerfile` before exposing the new UI/API. Keep one replica to avoid consuming extra Upstox connections. Existing environment variables remain sufficient; service-role credentials stay server-only. Pending orders keep subscriptions alive even when all browser clients disconnect.
3. Inspect the feed `/health` response. `execution.lastDiscovery` must advance, `execution.state` should be `idle` with no orders, and `execution.failures` must not grow. Health is also published to the database every five seconds for authenticated account reads. A live socket alone does not establish fresh executable quotes.
4. Deploy the Next.js UI/API. Existing market clients can omit `orderType`; limit requests require integer `limitPricePaise`. Trade and cancellation responses return `{ ok, data, order }`; watchlist writes return `{ ok, data }`. `GET /api/account?light=1` skips metadata and valuation, while full account reads schedule valuation after the response. All account mutations return a database revision to reject stale responses.
5. During a verified regular NSE/BSE session, submit a small paper limit away from the current price, confirm its reservation, close the browser, and inspect subsequent fresh-tick matching. Verify cancellation and a service restart. Check `paper_orders`, `paper_trades`, account cash/holdings, provider quote times, and feed health together. Weekend or out-of-session checks cannot establish live execution latency.

## Hosting requirement

The checked-in Render blueprint currently selects `plan: free`. Render free web services can spin down after 15 minutes without inbound traffic, so that tier cannot guarantee unattended order matching after browser closure. Reliable background matching requires an always-running instance. No billing plan is changed by this implementation. See [Render free service limitations](https://render.com/docs/free). Railway deployments likewise need a service configuration that stays running, using the existing single-replica configuration.

## Runtime behavior and diagnostics

- Order submission returns after the committed transaction; account reloads, valuation, metadata enrichment, and market refreshes do not block completion. Watchlists update optimistically and roll back an individual failed key.
- Visible open orders trigger lightweight account polling every two seconds. Background full account reads still maintain valuation snapshots at five-minute intervals. Focus refreshes account state without blocking interactions.
- Successful order responses include `Server-Timing` for authentication, market-data work, database mutation, and total handler time. Browser feedback latency and provider execution latency are separate measurements.
- A missing matcher heartbeat older than 15 seconds is shown as unavailable. Orders remain stored and reserved; no simulated fills are invented during an outage. API placement and worker matching both fail closed on stale observations or unverified sessions.
- To roll back the UI/service, leave the additive migration installed. Older market requests remain reservation-aware through the compatibility RPC. Cancel pending limits through the new authenticated API before retiring the matcher permanently.
