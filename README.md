# Stox

Indian stock research, full-market screening, and paper investing with Next.js, TypeScript, shadcn/Base UI, Supabase PostgreSQL, and Upstox. Guests can research freely; watchlists and portfolios require sign-in. There is no sample-data mode or real brokerage execution.

## Run locally

```sh
npm ci
npm run dev
```

Create `.env.local` from `.env.example` only if it does not already exist. On Windows use `Copy-Item .env.example .env.local`. Preserve existing credentials. Open http://localhost:3000; restart after environment or dependency changes.

## Services and database

1. Create a Supabase project and apply `supabase/migrations` in filename order. Existing installations of `001_stox.sql` need only later additive migrations. Never rerun the initial schema or reset an existing project.
2. Configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The server variable accepts a current `sb_secret_...` key or legacy service-role key. Never expose it to the browser.
3. Set `UPSTOX_ACCESS_TOKEN` to the complete Analytics Token without `Bearer `. Optionally set its actual ISO expiry in `UPSTOX_TOKEN_EXPIRY`. OAuth client keys are unnecessary. No brokerage order APIs are called.
4. Configure Supabase email/password authentication, email confirmation, Site URL and allowed `/auth` redirect URLs. Configure SMTP before inviting users. Review [password protection settings](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
5. Set a strong `HEALTH_CHECK_SECRET`. `/api/health` requires this bearer secret and reports database/token health, catalogue/snapshot timestamps, coverage, and recent job failures without credentials.

The dedicated **Stock Market app** project (`lyvffspytrzlbkorrzfj`, Mumbai) has all current migrations applied. Initial ingestion on 19 October 2026 published 8,864 active listings and 8,860 available prices. These are bootstrap counts, not fixed coverage guarantees. Fundamental backfill is partial and visible in the app.

Supabase is required for shared catalogue, cache and budgets, including guest research. Missing services produce unavailable states, never sample prices.

## Market ingestion and scheduling

Run jobs from a trusted runner, never a long-running Vercel request:

```sh
npm run sync:catalogue
npm run sync:snapshot -- --force
npm run sync:fundamentals
```

Scripts load `.env.local` when present and otherwise use runner environment variables. Import the catalogue and publish the first snapshot before using the screener. `--force` permits a deliberate initial/manual snapshot outside the collection window; it does not make old provider observations current.

Enable `.github/workflows/market-data.yml` on the repository default branch. Configure these GitHub Actions repository secrets privately:

| Secret                      | Purpose                      |
| --------------------------- | ---------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`  | Project URL                  |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server credential |
| `UPSTOX_ACCESS_TOKEN`       | Read-only market token       |
| `UPSTOX_TOKEN_EXPIRY`       | Optional actual ISO expiry   |

The catalogue runs at 07:45 IST daily. Snapshot and fundamentals runners start every 15 minutes. Snapshot collection checks weekdays, exchange status and the 09:15–16:15 IST window, including after-close collection. GitHub can delay scheduled jobs: observation times, completion times and coverage matter. Workflows are implemented locally; activate them by pushing to the default branch and configuring repository secrets.

Catalogue publication is atomic. Failed imports retain the prior version; missing listings become inactive. Snapshots freeze inventory and publish only after every listing has been attempted. Interrupted snapshots resume stored progress. A completed snapshot may contain explicitly unavailable prices. Fundamentals run for at most four minutes, prioritizing never-fetched/oldest companies. Ratios refresh daily, profiles weekly, unsupported responses after seven days. Repeat the command or allow scheduled runs to finish initial backfill.

Inspect `ingestion_runs` for status, cursor, processed count and sanitized errors; inspect `company_fundamentals` for per-part times/status. Database leases and workflow concurrency prevent duplicate jobs. Endpoint budgets permit at most 50 requests/minute, with background jobs limited to 40 to reserve interactive capacity. Quote batches contain at most 100 instruments. Interruptions defer work rather than publish partial snapshots.

## Product behaviour

- Server-paginated search covers supported Upstox NSE/BSE equities, ETFs and indices; derivatives, debt and mutual-fund schemes are excluded. Exchange listings remain distinct.
- Encoded canonical keys identify stock URLs. Legacy symbol URLs redirect to NSE where available. Inactive portfolio metadata is retained.
- Screener filters and sort are shareable through the URL. Prices/change/volume come from one published snapshot. Fundamentals are shared by ISIN; filters exclude missing fields only when required. Zero and negative ratios are preserved.
- Company market capitalisation is not inferred from sector market capitalisation and is not a filter.
- Visible stock, watchlist and holding quotes refresh in bounded batches, targeting ten seconds when budget permits. Hidden tabs pause polling; requests cancel or back off. Charts are cached.
- New accounts start empty with ₹1,00,000 virtual cash. Eligible whole-share orders require the selected exchange's open session and a trustworthy recent server quote. Indices, suspended listings and unsupported lot sizes are research-only.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm audit --omit=dev
```

Tests cover normalization, publication/failed-refresh retention, ratios/missing values, dual-exchange positions, session/freshness checks, cash/holdings/idempotency, database permissions and shared budgets. PGlite applies actual migrations; its single connection does not replace deployed multi-connection load tests. Desktop/mobile browser tests mock external services and cover search, details, screener URLs, empty accounts, watchlists, orders, portfolio and recovery. Fixtures never act as application fallbacks. Browser tests use port 3100 and `.next-e2e`.

## Deployment

Import into Vercel, configure environment variables and `NEXT_PUBLIC_SITE_URL`, and update Supabase redirect URLs. Build with `npm run build`. Keep ingestion on GitHub Actions. Configure a protected health monitor, SMTP, authentication limits, hosting abuse controls and alerts for stale snapshots/failed jobs. Sanitized application errors are logged; configure a hosting log drain/error monitor as needed.

Review Upstox redistribution permissions and service limits before broad public access. No deployment or secret publication is automatic. Some development-tool dependencies have upstream advisories; do not force incompatible downgrades to silence them.

- [Architecture and data model](docs/architecture.md)
- [Evaluator walkthrough](docs/evaluator-walkthrough.md)
- [Paper-investing assumptions](docs/simulation.md)
