import { PGlite } from "@electric-sql/pglite"
import { readFileSync } from "node:fs"
import { beforeAll, afterAll, it, expect } from "vitest"
const db = new PGlite()
beforeAll(async () => {
  await db.exec(
    "create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select null::uuid$$;"
  )
  for (const file of [
    "001_stox.sql",
    "20261019143431_full_market_discovery.sql",
    "20261020080300_market_universes.sql",
  ])
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"))
  await db.exec(`insert into public.market_instruments(instrument_key,symbol,name,exchange,isin,kind,classification,lot_size,status,imported_at,generation) values
   ('NSE_EQ|INE123A01010','AAA','Alpha','NSE','INE123A01010','equity','EQ',1,'active',now(),gen_random_uuid()),
   ('BSE_EQ|INE123A01010','AAA','Alpha','BSE','INE123A01010','equity','A',1,'active',now(),gen_random_uuid()),
   ('NSE_EQ|INE456A01010','BBB','Beta','NSE','INE456A01010','equity','EQ',1,'active',now(),gen_random_uuid());`)
}, 60000)
afterAll(() => db.close())
it("filters full membership before pagination, chooses NSE, and uses BSE for Sensex", async () => {
  for (const id of ["nifty50", "sensex"])
    await db.query(
      "select public.publish_universe($1,'https://official.example/list','2026-10-20',array['INE123A01010'])",
      [id]
    )
  const screen = async (universe: string) =>
    (
      await db.query<{
        r: { total: number; data: { exchange: string; isin: string }[] }
      }>("select public.screen_market($1::jsonb,1,1) r", [
        JSON.stringify({ universe, companies: "true" }),
      ])
    ).rows[0].r
  expect(await screen("nifty50")).toMatchObject({
    total: 1,
    data: [{ exchange: "NSE", isin: "INE123A01010" }],
  })
  expect(await screen("sensex")).toMatchObject({
    total: 1,
    data: [{ exchange: "BSE" }],
  })
  expect((await screen("all")).total).toBe(2)
  await expect(
    db.query(
      "select public.publish_universe('nifty50','bad','2026-10-20',array[]::text[])"
    )
  ).rejects.toThrow("Invalid membership")
  expect((await screen("nifty50")).total).toBe(1)
  await db.query(
    "select public.publish_universe('nifty50','https://official.example/new','2026-10-21',array['INE456A01010'])"
  )
  expect((await screen("nifty50")).data[0].isin).toBe("INE456A01010")
})
it("restricts membership writes and reads to service_role", async () => {
  const result = await db.query<{
    write: boolean
    read: boolean
    invoke: boolean
  }>(
    "select has_table_privilege('authenticated','public.market_universe_members','INSERT') write,has_table_privilege('anon','public.market_universe_members','SELECT') read,has_function_privilege('authenticated','public.publish_universe(text,text,date,text[])','EXECUTE') invoke"
  )
  expect(result.rows[0]).toEqual({ write: false, read: false, invoke: false })
})
