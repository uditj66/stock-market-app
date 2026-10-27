# Shared discovery rankings

Explore now uses a single completed generation for Most active stocks, Top movers and Most active ETFs. Changing the group does not change the source of prices. Ranking rows never merge streamed prices into snapshot prices. Stock research and intraday charts retain their independent live/history paths.

The three previously unresolved official index members were REITs (RR instrument type). The catalogue now imports that type and propagates REIT classification across exchanges by ISIN. Index research includes these securities; paper order controls, the account API and database triggers reject REIT trading.

Catalogue publication requires contract version 2. Older deployed importers fail before altering listings, so they cannot silently undo REIT support during rollout. A completed catalogue import permits one corrected closing refresh if membership changed after the previous final generation.

## Collector

Supabase Cron invokes `market-rankings` every 30 seconds through pg_net. The function validates a dedicated Vault secret; browser roles cannot read the secret, configure the worker or invoke its mutation RPCs. Upstox credentials are stored in Vault and never returned by the web API. No paid resources or Redis database are required.

Each collection obtains a 28-second shared snapshot lease and has a 25-second collection deadline. Three workers request up to 500 instruments each from the official V3 full-quote endpoint. The manifest is frozen when the generation starts. Every requested batch must finish staging before atomic publication. Missing values remain null. Budget denial, timeout, provider rejection or expired credentials retain the previous publication, with its original timestamp.

Discovery collection covers active stocks, REITs and ETFs. Research indices are excluded because some indices in the provider master reject the full-quote endpoint. Their existing quote/live path remains available.

Provider session timings are cached for five minutes; missing timings prevent collection. A successful post-close generation is collected once per confirmed closing window. Confirmed same-day session windows remain useful for stale-data health reporting even when collection stops. Outside sessions, retain the completed session's results.

A worker restarted later in the same evening can recover a missed closing refresh. The next calendar day forces session timings to reload; yesterday's cached window is never treated as today's session.

Legacy snapshot jobs cannot acquire the lease while the collector is enabled. Fundamentals cannot acquire their ingestion lease during confirmed open sessions. This also protects against older deployed versions of those jobs. Catalogue imports continue normally.

Only three completed generations are retained. Abandoned collector staging expires after ten minutes and is checked on each collection. Daily maintenance removes old unreferenced snapshot run logs and Cron history. Collection stops at a 400 MiB database soft limit; no upgrade is performed.

## APIs and UI

- `GET /api/market?type=ranking-status` returns generation ID, collection/publication times, session state, coverage, errors, duration, manifest size, provider bytes and database size.
- `GET /api/market?type=rankings&generationId=<uuid>&universe=<group>&sort=gainers|losers|volume` returns a bundle containing active stocks, movers and ETFs, all pinned to the requested generation.
- Existing screen callers remain compatible. `generationId=<uuid>` pins a screen request; an expired or unpublished generation returns HTTP 410 with `GENERATION_EXPIRED`.
- Browser status polling runs every ten seconds while visible. Rows are fetched only when the generation or filters change. All sections advance together after the complete bundle arrives. Aborted or obsolete requests cannot overwrite the current selection.
- Enabled discovery reads “Updates every 30 seconds,” with publication time and collection window. It does not claim tick-by-tick streaming. During an open session, publication age greater than 60 seconds produces a delayed warning. Chart freshness is labelled separately.
- Coverage reports official membership, supported members, priced members and unresolved ISINs separately.

## Operations

Run trusted administration from the repository with the existing `.env.local`:

```powershell
npx tsx --env-file-if-exists=.env.local scripts/ranking-collector-admin.ts --configure
npx tsx --env-file-if-exists=.env.local scripts/ranking-collector-admin.ts --validate
```

Configuration rotates the provider credential held in Vault but does not toggle the schedule. Re-run it whenever the existing provider credential changes. Never paste credentials into SQL history or chat. Validation performs three authenticated cycles, 30 seconds apart; it does not enable collection by itself.

Activate only after hosted validation:

```sql
update public.ranking_control set enabled=true,serving_enabled=true where id=true;
select cron.alter_job((select jobid from cron.job where jobname='stox-ranking-collector'),active:=true);
```

Roll back collection before using the legacy recovery command:

```sql
select cron.alter_job((select jobid from cron.job where jobname='stox-ranking-collector'),active:=false);
update public.ranking_control set enabled=false,serving_enabled=false where id=true;
```

Then run `npm run sync:snapshot` during the provider collection window. The UI continues to show the original snapshot timestamp. Do not force a timestamp forward or call an incomplete refresh live.

`/api/health` requires the existing health secret and reports publication age, collector health and quota estimates. Inspect database publication records, not only Cron's “succeeded” status: pg_net dispatch success does not prove that the HTTP worker published. `ranking_control.last_error` and the function's sanitized result explain failures.

## Hosted validation on 27 October 2026

Three initial complete generations priced all 8,538 collected listings in 2.364, 1.992 and 2.518 seconds. Subsequent Cron-driven generations completed in approximately 3.9–5.9 seconds. Recent runtime shutdown logs reported approximately 150–180 ms CPU. Catalogue membership resolved 50/50, 100/100, 500/500 and 751/751 for the requested Nifty groups. Counts can change with authoritative catalogue imports.

The key manifest measured about 119.5 kB per cycle: approximately 1.97 GB of uncompressed database payload over 22 regular sessions at a 30-second cadence. This excludes client/API traffic, session checks and other existing account usage; it is a forecast, not a free-quota guarantee. Provider responses measured about 10.1 MB per cycle of incoming data, not browser egress. A continuously scheduled worker uses approximately 86,400 invocations per 30-day month, below the advertised 500,000 free allowance. Egress and database limits still apply to the whole account.

The database remained around 90–93 MB during initial cycling with three published generations retained. Continued quota observation is required as usage grows; free services have no uninterrupted availability guarantee.

After the market-session run and corrected closing refresh, database size was approximately 100 MB. The corrected final generation again priced all 8,538 listings, including all 500 Nifty 500 and 751 Total Market constituents. Final verification passed lint, TypeScript, all 229 unit tests and the production build; targeted desktop/mobile tests cover atomic advancement, obsolete responses, expired generations, fixed ranking colours and all five named groups after closure.
