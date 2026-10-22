import { PGlite } from "@electric-sql/pglite"
import { readFileSync } from "node:fs"
import { beforeAll, afterAll, it, expect } from "vitest"
const db = new PGlite(),
  first = "00000000-0000-4000-8000-000000000001",
  second = "00000000-0000-4000-8000-000000000002"
beforeAll(async () => {
  await db.exec(
    "create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select null::uuid$$;"
  )
  for (const path of [
    "001_stox.sql",
    "20261020112624_market_reliability.sql",
    "20261021163000_chart_history_cache.sql",
  ])
    await db.exec(readFileSync(`supabase/migrations/${path}`, "utf8"))
}, 60000)
afterAll(() => db.close())
it("grants chart refresh ownership once and retains stale data across midnight and weekends", async () => {
  const key = "history:v6:index:1D:candles:1"
  const claim = await db.query<{
    result: { claimed: boolean; payload: unknown }
  }>("select public.claim_chart_history($1,$2,60) result", [key, first])
  expect(claim.rows[0].result.claimed).toBe(true)
  const busy = await db.query<{ result: { claimed: boolean } }>(
    "select public.claim_chart_history($1,$2,60) result",
    [key, second]
  )
  expect(busy.rows[0].result.claimed).toBe(false)
  await db.query(
    "select public.finish_market_cache_owned($1,$2,'{\"data\":[]}'::jsonb)",
    [key, first]
  )
  const fresh = await db.query<{
    result: { fresh: boolean; claimed: boolean }
  }>("select public.claim_chart_history($1,$2,60) result", [key, second])
  expect(fresh.rows[0].result).toMatchObject({ fresh: true, claimed: false })
  await db.query(
    "update public.market_cache set updated_at=now()-interval '3 days' where cache_key=$1",
    [key]
  )
  const stale = await db.query<{
    result: { payload: unknown; claimed: boolean; updated_at: string }
  }>("select public.claim_chart_history($1,$2,60) result", [key, second])
  expect(stale.rows[0].result).toMatchObject({
    claimed: true,
    payload: { data: [] },
  })
  expect(stale.rows[0].result.updated_at).toBeTruthy()
  const denied = await db.query<{ allowed: boolean }>(
    "select has_function_privilege('authenticated','public.claim_chart_history(text,uuid,integer)','EXECUTE') allowed"
  )
  expect(denied.rows[0].allowed).toBe(false)
  await db.query(
    "update public.market_cache set updated_at=now()-interval '8 days',leased_until=null where cache_key=$1",
    [key]
  )
  const expired = await db.query<{ result: { payload: unknown } }>(
    "select public.claim_chart_history($1,$2,60) result",
    [key, first]
  )
  expect(expired.rows[0].result.payload).toBeNull()
})
it("prevents an expired cache owner from overwriting or releasing its replacement", async () => {
  await db.query("select public.claim_market_cache_owned('test',$1,60)", [
    first,
  ])
  await db.exec(
    "update public.market_cache set leased_until=now()-interval '1 second' where cache_key='test'"
  )
  await db.query("select public.claim_market_cache_owned('test',$1,60)", [
    second,
  ])
  const stale = await db.query<{ saved: boolean }>(
    "select public.finish_market_cache_owned('test',$1,'{\"old\":true}') saved",
    [first]
  )
  expect(stale.rows[0].saved).toBe(false)
  await db.query("select public.release_market_cache_owned('test',$1)", [first])
  const owner = await db.query<{ lease_owner: string }>(
    "select lease_owner from public.market_cache where cache_key='test'"
  )
  expect(owner.rows[0].lease_owner).toBe(second)
  const saved = await db.query<{ saved: boolean }>(
    "select public.finish_market_cache_owned('test',$1,'{\"new\":true}') saved",
    [second]
  )
  expect(saved.rows[0].saved).toBe(true)
})
it("shares the same conservative budget across endpoint names and reserves foreground capacity", async () => {
  const result = await db.query<{ allowed: boolean }>(
    "select public.acquire_provider_budget('endpoint-'||n::text,true) allowed from generate_series(1,41) n"
  )
  expect(result.rows.filter((r) => r.allowed)).toHaveLength(40)
  const foreground = await db.query<{ allowed: boolean }>(
    "select public.acquire_provider_budget('other',false) allowed from generate_series(1,11)"
  )
  expect(foreground.rows.filter((r) => r.allowed)).toHaveLength(10)
  const privileges = await db.query<{ allowed: boolean }>(
    "select has_function_privilege('authenticated','public.finish_market_cache_owned(text,uuid,jsonb)','EXECUTE') allowed"
  )
  expect(privileges.rows[0].allowed).toBe(false)
})
