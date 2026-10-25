# Architecture

```mermaid
flowchart LR
  UI[Next.js + shadcn workspace] --> Auth[Supabase Auth]
  UI --> API[Next.js API routes]
  API --> Verify[Verify bearer user for personal actions]
  Verify --> RPC[Service-only transactional functions]
  RPC --> Accounts[(Accounts, holdings, trades, watchlists)]
  API --> Market[(Catalogue, company data, published snapshots)]
  API --> Cache[(Per-instrument cache and shared budgets)]
  Cache --> Upstox[Upstox read-only APIs]
  Jobs[GitHub Actions runners] --> Leases[Persistent ingestion leases and progress]
  Jobs --> Market
  Jobs --> Cache
```

The browser gets only the Supabase publishable key. Upstox and privileged database credentials remain in server modules or trusted job runners. Account routes validate the bearer token with Supabase getUser and never trust supplied user IDs or execution prices. Public research and backend jobs share service-layer database access; RLS grants no public catalogue-table writes or privileged function execution.

## Data model

```mermaid
erDiagram
  AUTH_USERS ||--|| PAPER_ACCOUNTS : funds
  AUTH_USERS ||--o{ WATCHLISTS : saves
  AUTH_USERS ||--o{ PAPER_HOLDINGS : holds
  AUTH_USERS ||--o{ PAPER_TRADES : executes
  AUTH_USERS ||--o{ PORTFOLIO_SNAPSHOTS : records
  INSTRUMENTS }o--o| COMPANY_FUNDAMENTALS : ISIN
  INSTRUMENTS ||--o| MARKET_QUOTES : observes
  MARKET_SNAPSHOTS ||--o{ SNAPSHOT_QUOTES : contains
  INSTRUMENTS ||--o{ SNAPSHOT_QUOTES : identifies
  INGESTION_RUNS ||--o{ CATALOGUE_STAGING : stages
  INSTRUMENTS {
    text instrument_key PK
    text exchange
    text isin
    text symbol
    text kind
    text status
    integer lot_size
    timestamptz imported_at
  }
  COMPANY_FUNDAMENTALS {
    text isin PK
    text sector
    numeric pe
    numeric pb
    numeric roe
    numeric roce
    timestamptz ratios_at
    timestamptz profile_at
  }
  PAPER_HOLDINGS {
    uuid user_id PK
    text instrument_key PK
    integer quantity
    numeric cost
  }
  PAPER_TRADES {
    uuid id PK
    uuid user_id
    text instrument_key
    text side
    integer quantity
    numeric price
    numeric realised
    timestamptz quote_at
  }
```

Exchange listings have different canonical keys, prices, quantities and trades. Fundamentals join by ISIN. Missing listings become inactive, retaining portfolio metadata. Older unknown account references are retained as inactive archived instruments. Additive migrations preserve balances and trade history.

All tables have RLS. Users can read their own personal records; direct client financial writes are denied. Market/ingestion tables intentionally have no client policies. The service backend authorizes writes. Trade execution locks the account then affected holding, uses decimal arithmetic and updates cash, weighted cost and trade history atomically. Replaying the same UUID returns its result; differing details are rejected.

Catalogue imports stage complete NSE/BSE/suspension files and publish atomically. Search uses indexed symbol/ISIN/text fields with exact-symbol precedence. Snapshots inventory active keys, persist attempted observations, then switch the published version only after completion. Screener filters operate against that single version; quote times may differ across its collection period. Nulls remain null. Company profiles and ratios have independent status/refresh times.

Shared endpoint-specific fixed-minute budgets allow 50 provider calls/minute with a 40 background limit. Per-instrument leases prevent redundant refreshes. Quotes batch at most 100 keys. Chart cache TTL is 60 seconds intraday and one hour daily. Visible polling targets ten seconds, backs off on failures and pauses in hidden tabs. Background jobs resume persisted cursors under database/workflow leases; they do not run inside Vercel handlers.

## Interfaces

| Route                                                | Behaviour                                                      |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| `GET /api/market?keys=...`                           | Requested-key quotes, metadata and exchange sessions           |
| `?type=search&q=...&exchange=NSE&kind=equity&page=1` | Ranked paginated search, totals and coverage                   |
| `?type=instrument&key=...`                           | Listing resolution and company fundamentals                    |
| `?type=lookup&keys=...`                              | Bounded metadata lookup                                        |
| `?type=screen&sort=gainers&page=1`                   | Filtered snapshot results with coverage/freshness              |
| `?type=coverage`                                     | Catalogue, price and fundamental coverage                      |
| `?type=history&key=...&range=1D`                     | Ordered deduplicated history; 1D/1W/1M/1Y                      |
| `GET /api/account`                                   | Authorized balances, reservations, orders, holdings, trades, snapshots and watchlist; `?light=1` skips metadata and valuation |
| `POST /api/account`                                  | Watchlist persistence, idempotent market/limit paper orders, or cancellation; returns committed account state |
| `GET /api/health`                                    | Protected operational health, coverage and recent jobs         |

Errors use `{ error: { code, message } }`. Compatibility Upstox routes retain old response shapes and share provider budgets. Groww and token-return OAuth routes are retired. Canonical key stock URLs resolve client research data; legacy symbol URLs redirect server-side to NSE when available.

## Verification boundaries

PGlite applies real migrations and tests monetary operations, leases, restricted access, catalogue publication and snapshot consistency. Browser tests use external-service fixtures, not production sample mode. Real SMTP delivery, deployed multi-connection load, scheduler activation and external provider availability remain operational checks. Runtime integration has also verified real NSE/BSE CANBK, an ETF, history, canonical navigation, legacy redirects and snapshot filters.
