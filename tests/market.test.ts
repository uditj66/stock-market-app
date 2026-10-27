import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { readFileSync } from "node:fs"
import {
  buildCatalogue,
  normalizeInstrument,
  normalizeRatios,
  parseTimestamp,
} from "../lib/stox/instrument-data"
const at = "2026-10-19T09:00:00Z",
  run = "00000000-0000-4000-8000-000000000100"
const raw = (exchange = "NSE", symbol = "NEWCO", isin = "INE123A01010") => ({
  segment: `${exchange}_EQ`,
  exchange,
  trading_symbol: symbol,
  name: `${symbol} INDUSTRIES`,
  isin,
  instrument_key: `${exchange}_EQ|${isin}`,
  instrument_type: exchange === "NSE" ? "EQ" : "A",
  lot_size: 1,
})
describe("instrument normalization", () => {
  it("keeps official RR constituents as research-only REIT instruments", () => {
    const paired = buildCatalogue(
      [{ ...raw(), instrument_type: "RR" }, raw("BSE")],
      [],
      at
    )
    expect(paired.map((i) => i.kind)).toEqual(["reit", "reit"])
    expect(
      normalizeInstrument({ ...raw(), instrument_type: "RR" }, at)?.kind
    ).toBe("reit")
    expect(
      normalizeInstrument({ ...raw(), instrument_type: "N0" }, at)
    ).toBeNull()
  })
  it("excludes bonds and schemes, identifies ETFs and gives BOD precedence", () => {
    expect(
      normalizeInstrument({ ...raw(), instrument_type: "N0" }, at)
    ).toBeNull()
    expect(
      normalizeInstrument(
        {
          ...raw(),
          isin: "INF123A01010",
          name: "Example MF Scheme",
          instrument_type: "MF",
        },
        at
      )
    ).toBeNull()
    expect(
      normalizeInstrument(
        { ...raw(), isin: "INF123A01010", name: "Example Gold ETF" },
        at
      )?.kind
    ).toBe("etf")
    expect(buildCatalogue([raw()], [raw()], at)[0].status).toBe("active")
  })
  it("parses zero, negatives and percentages without treating missing ratios as zero", () => {
    expect(
      normalizeRatios([
        { name: "P/E", company_value: "-4.2", sector_value: "18.25" },
        { name: "P/B", company_value: "0" },
        { name: "ROE", company_value: "12.5%" },
        { name: "ROCE", company_value: "N/A" },
      ])
    ).toEqual({ pe: -4.2, pb: 0, roe: 12.5, roce: null, sector_pe: 18.25 })
    expect(
      normalizeRatios([{ name: "P/E", sector_value: "N/A" }]).sector_pe
    ).toBeNull()
    expect(
      normalizeRatios([{ name: "P/E", sector_value: "0" }]).sector_pe
    ).toBe(0)
    expect(parseTimestamp("1792400400000")).not.toBeNull()
  })
})
const db = new PGlite()
beforeAll(async () => {
  await db.exec(
    "create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select null::uuid$$;"
  )
  await db.exec(readFileSync("supabase/migrations/001_stox.sql", "utf8"))
  await db.exec(
    readFileSync(
      "supabase/migrations/20261019143431_full_market_discovery.sql",
      "utf8"
    )
  )
  await db.exec(
    "insert into auth.users values('00000000-0000-4000-8000-000000000201'); insert into public.watchlists(user_id,instrument_key) values('00000000-0000-4000-8000-000000000201','NSE_EQ|INEOLD001010');"
  )
  await db.exec(
    readFileSync(
      "supabase/migrations/20261019145655_retain_archived_listings.sql",
      "utf8"
    )
  )
  await db.exec(
    readFileSync(
      "supabase/migrations/20261026080411_company_sector_pe.sql",
      "utf8"
    )
  )
}, 60000)
afterAll(() => db.close())
describe.sequential("full-market PostgreSQL", () => {
  it("stores the provider sector benchmark without changing company P/E or RLS", async () => {
    const values = normalizeRatios([
      { name: "P/E", company_value: "8", sector_value: "12.6" },
    ])
    await db.query(
      "insert into public.company_fundamentals(isin,pe,sector_pe) values($1,$2,$3)",
      ["INESECTOR0101", values.pe, values.sector_pe]
    )
    expect(
      (
        await db.query(
          "select pe,sector_pe from public.company_fundamentals where isin='INESECTOR0101'"
        )
      ).rows
    ).toEqual([{ pe: "8", sector_pe: "12.6" }])
    expect(
      (
        await db.query(
          "select relrowsecurity from pg_class where oid='public.company_fundamentals'::regclass"
        )
      ).rows
    ).toEqual([{ relrowsecurity: true }])
    await db.query(
      "delete from public.company_fundamentals where isin='INESECTOR0101'"
    )
  })
  it("rejects an incomplete import, atomically publishes both exchanges, and ranks exact symbols", async () => {
    await db.query(
      "insert into public.ingestion_runs(id,job)values($1,'catalogue')",
      [run]
    )
    const nse = normalizeInstrument(raw(), at)!,
      bse = normalizeInstrument(raw("BSE"), at)!
    await db.query("insert into public.catalogue_staging values($1,$2,$3)", [
      run,
      nse.key,
      JSON.stringify(nse),
    ])
    await expect(
      db.query("select public.publish_catalogue($1)", [run])
    ).rejects.toThrow("exchange")
    await db.query("insert into public.catalogue_staging values($1,$2,$3)", [
      run,
      bse.key,
      JSON.stringify(bse),
    ])
    await db.query("select public.publish_catalogue($1)", [run])
    const result = await db.query<{
      r: { data: { exchange: string }[]; total: number }
    }>("select public.search_market('NEWCO','','',1,1) r")
    expect(result.rows[0].r.total).toBe(2)
    expect(result.rows[0].r.data).toHaveLength(1)
    const old = await db.query(
      "select * from public.market_instruments where status='active'"
    )
    expect(old.rows).toHaveLength(2)
  })
  it("does not publish incomplete snapshots and applies numeric filters before pagination", async () => {
    const id = "00000000-0000-4000-8000-000000000101"
    await db.query(
      "insert into public.ingestion_runs(id,job)values($1,'snapshot')",
      [id]
    )
    await db.query("select public.begin_snapshot($1)", [id])
    await expect(
      db.query("select public.publish_snapshot($1)", [id])
    ).rejects.toThrow("incomplete")
    await db.query(
      "update public.snapshot_quotes set fetched=true,price=100,change_pct=5,volume=1000 where snapshot_id=$1",
      [id]
    )
    await db.query("select public.publish_snapshot($1)", [id])
    await db.exec(
      "update public.company_fundamentals set pe=0,roe=-3,ratios_status='ready',ratios_at=now()"
    )
    const result = await db.query<{
      r: { data: unknown[]; total: number; coverage: { priced: number } }
    }>('select public.screen_market(\'{"peMax":0,"priceMin":50}\',1,20) r')
    expect(result.rows[0].r.total).toBe(2)
    expect(result.rows[0].r.coverage.priced).toBe(2)
    const none = await db.query<{ r: { total: number } }>(
      "select public.screen_market('{\"roeMin\":0}',1,20) r"
    )
    expect(none.rows[0].r.total).toBe(0)
  })
  it("retains archived account listings and keeps cross-exchange positions separate", async () => {
    const archived = await db.query<{ status: string; lot_size: number }>(
      "select status,lot_size from public.market_instruments where instrument_key='NSE_EQ|INEOLD001010'"
    )
    expect(archived.rows[0]).toMatchObject({ status: "inactive", lot_size: 0 })
    const owner = "00000000-0000-4000-8000-000000000201"
    const trade = (id: string, key: string, side: string, qty: number) =>
      db.query("select public.execute_paper_trade($1,$2,$3,$4,$5,100,now())", [
        owner,
        id,
        key,
        side,
        qty,
      ])
    await trade(
      "00000000-0000-4000-8000-000000000301",
      "NSE_EQ|INE123A01010",
      "buy",
      2
    )
    await trade(
      "00000000-0000-4000-8000-000000000302",
      "BSE_EQ|INE123A01010",
      "buy",
      3
    )
    const holdings = await db.query(
      "select * from public.paper_holdings where user_id=$1",
      [owner]
    )
    expect(holdings.rows).toHaveLength(2)
    await db.exec(
      "update public.market_instruments set status='inactive' where instrument_key='NSE_EQ|INE123A01010'"
    )
    await expect(
      trade(
        "00000000-0000-4000-8000-000000000303",
        "NSE_EQ|INE123A01010",
        "buy",
        1
      )
    ).rejects.toThrow("research-only")
    await trade(
      "00000000-0000-4000-8000-000000000301",
      "NSE_EQ|INE123A01010",
      "buy",
      2
    )
    await trade(
      "00000000-0000-4000-8000-000000000304",
      "NSE_EQ|INE123A01010",
      "sell",
      1
    )
    await db.exec(
      "update public.market_instruments set status='suspended' where instrument_key='BSE_EQ|INE123A01010'"
    )
    await expect(
      trade(
        "00000000-0000-4000-8000-000000000305",
        "BSE_EQ|INE123A01010",
        "sell",
        1
      )
    ).rejects.toThrow("research-only")
  })
  it("a failed later import retains the last successful catalogue", async () => {
    const id = "00000000-0000-4000-8000-000000000401"
    await db.query(
      "insert into public.ingestion_runs(id,job)values($1,'catalogue')",
      [id]
    )
    await expect(
      db.query("select public.publish_catalogue($1)", [id])
    ).rejects.toThrow("exchange")
    const current = await db.query(
      "select * from public.market_instruments where instrument_key='NSE_EQ|INE123A01010'"
    )
    expect(current.rows).toHaveLength(1)
  })
  it("reserves interactive capacity and denies client ingestion access", async () => {
    const result = await db.query<{ r: boolean }>(
      "select public.acquire_provider_budget('test',true) r from generate_series(1,41)"
    )
    expect(result.rows.filter((r) => r.r)).toHaveLength(40)
    const interactive = await db.query<{ r: boolean }>(
      "select public.acquire_provider_budget('test',false) r"
    )
    expect(interactive.rows[0].r).toBe(true)
    await db.exec("set role authenticated")
    await expect(
      db.query("select public.publish_catalogue($1)", [run])
    ).rejects.toThrow("permission denied")
    await expect(
      db.query("select * from public.market_instruments")
    ).rejects.toThrow("permission denied")
    await db.exec("reset role")
  })
})
