import { PGlite } from "@electric-sql/pglite"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, expect, it } from "vitest"
import type { SectorTrend } from "../lib/stox/discovery"
const db = new PGlite()
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.market_snapshots(id text,published boolean,completed_at timestamptz);
    create table public.market_instruments(instrument_key text,isin text,status text,kind text,exchange text);
    create table public.company_fundamentals(isin text,sector text);
    create table public.snapshot_quotes(snapshot_id text,instrument_key text,price numeric,change_pct numeric);
    insert into market_snapshots values('old',true,'2026-10-25'),('new',true,'2026-10-26'),('unpublished',false,'2026-10-27');
    insert into market_instruments values('NSE|A','A','active','equity','NSE'),('BSE|A','A','active','equity','BSE'),('BSE|B','B','active','equity','BSE'),('NSE|C','C','active','equity','NSE'),('NSE|D','D','active','equity','NSE'),('NSE|E','E','active','equity','NSE'),('NSE|F','F','active','etf','NSE'),('NSE|G','G','active','equity','NSE');
    insert into company_fundamentals values('A','Bank'),('B','Bank'),('C','Bank'),('D','Bank'),('E','Bank'),('F','Bank'),('G','Unknown');
    insert into snapshot_quotes values('new','NSE|A',100,10),('new','BSE|A',100,99),('new','BSE|B',100,-5),('new','NSE|C',100,0),('new','NSE|D',null,9),('new','NSE|E',100,null),('new','NSE|F',100,200),('old','NSE|A',100,100),('unpublished','NSE|A',100,200);`)
  await db.exec(
    readFileSync(
      new URL(
        "../supabase/migrations/20261026124408_explore_sector_trends.sql",
        import.meta.url
      ),
      "utf8"
    )
  )
}, 30000)
afterAll(() => db.close())
it("aggregates one preferred listing per company from the latest published snapshot", async () => {
  const result = (
    await db.query<{ value: { data: SectorTrend[]; asOf: string } }>(
      "select explore_sector_trends() as value"
    )
  ).rows[0].value
  expect(result.data).toHaveLength(1)
  expect(result.data[0]).toMatchObject({
    sector: "Bank",
    total: 5,
    priced: 3,
    gainers: 1,
    losers: 1,
    unchanged: 1,
  })
  expect(result.data[0].averageChange).toBeCloseTo(5 / 3)
  expect(result.asOf).toContain("2026-10-26")
})
it("restricts direct aggregate access to the service role", async () => {
  const result = (
    await db.query<{ anon: boolean; service: boolean }>(
      "select has_function_privilege('anon','explore_sector_trends()','execute') anon,has_function_privilege('service_role','explore_sector_trends()','execute') service"
    )
  ).rows[0]
  expect(result).toEqual({ anon: false, service: true })
})
it("returns unavailable averages when no published snapshot exists", async () => {
  await db.exec("update market_snapshots set published=false")
  const result = (
    await db.query<{ value: { data: SectorTrend[]; asOf: null } }>(
      "select explore_sector_trends() value"
    )
  ).rows[0].value
  expect(result.asOf).toBeNull()
  expect(result.data[0]).toMatchObject({ priced: 0, averageChange: null })
})
