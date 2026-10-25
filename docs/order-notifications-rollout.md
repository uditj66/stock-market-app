# Paper order notifications and modification

Notifications are in-app only. Lifecycle events begin with rollout; existing orders do not receive fabricated historical events. No Upstox broker orders are sent.

## Behavior

- Market orders still need a verified regular session and fresh server quote. Limits can reserve resources at any time and stay open until filled or cancelled.
- Open limits support quantity and price edits, with immutable original placement inputs, edit request receipts, account locking, version checks, and reservation recalculation. A revised order cannot execute from an observation older than its activation time. A qualifying fresh observation after the edit is required.
- Placed, modified, cancelled, executed, and rejected events are written by order triggers in the same transaction as the change. Notification details are immutable; read timestamps can change. Owners can select their own events; API writes require server credentials.
- The bell shows the latest ten events; the inbox pages twenty at a time. Mark all read uses an observed ID watermark so later arrivals stay unread. Opening the bell does not mark anything read.
- One owner-filtered Realtime channel delivers new events. Mutation responses and deliveries deduplicate by event ID. Focus/reconnect recover missed events; visible tabs poll every five seconds if Realtime is unavailable. Historical loads do not replay toasts. Execution events refresh lightweight account state.

## Rollout and verification, 25 October 2026

1. Applied `20261025155602_order_notifications_and_modification.sql` to the existing Supabase project. Verified both new tables have RLS and only `order_notifications` is in `supabase_realtime`.
2. Pushed the updated matcher and schema in `140f017`, then UI/API in `aabc5a1`. Vercel reported success for both deployments. Render's public health endpoint returned HTTP 200, zero execution failures, and a current discovery heartbeat.
3. Production API/Realtime verification used a temporary confirmed test user. Placed a one-share limit buy at one paise, modified it to two shares at two paise, retried the original placement, cancelled twice, and retried the edit after cancellation. Exactly three events arrived: placed, modified, cancelled. Reservation changed to four paise and then zero. Original placement and modification retries remained valid. Mark all read left zero unread. The test user and all dependent records were deleted; a database query confirmed no verification users remained.
4. Local validation: ESLint, TypeScript, production build, and all 184 unit/database tests passed. Eighteen desktop/mobile notification checks cover persistence, pagination, read-state races, Realtime outage recovery, keyboard focus, account cleanup, both edit sides, off-hours limits, and inbox Retry. All fourteen existing watchlist, order, uncertain-retry, and keyboard-journey regression checks passed.

The production smoke test measured 4,819 ms placement and 4,602 ms modification round trips. Placement's server timings were authentication 454 ms, market observation 1,443 ms, database mutation 273 ms, and total 4,141 ms. Cancellation samples were 1,146–1,813 ms. These are individual deployment observations, not latency guarantees. Submission feedback is immediate, while execution appears only after confirmation.

Execution/rejection event creation and fresh-session matching are covered by local database/matcher tests. Deployed open-session execution and executed/rejected Realtime delivery remain unverified during this off-hours rollout. Fresh quote delivery and the existing free Render service's sleep behavior remain execution limits. Closing prices and historical candle ranges never fill orders.

Supabase's security advisor reports the new receipt table as RLS-enabled without client policies; this intentionally denies client access to server-only modification receipts ([advisor explanation](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy)). The project's existing [leaked-password protection setting](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) remains disabled; auth configuration was outside this rollout. Performance advisories contained existing unused-index notices, with no new missing foreign-key index warning.
