import { PGlite } from "@electric-sql/pglite"
import { readFileSync, readdirSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
const db = new PGlite()
let counter = 100
const uuid = () =>
  `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`
const query = async <T>(sql: string, args: unknown[] = []) =>
  (await db.query<{ v: T }>(sql, args)).rows[0]?.v
const keys = [
  "NSE_EQ|INE123A01010",
  "BSE_EQ|INE123A01010",
  "NSE_EQ|INE0FDU25010",
]
async function begin() {
  const id = uuid(),
    owner = uuid()
  const manifest = await query("select public.ranking_begin($1,$2) v", [
    id,
    owner,
  ])
  return { id, owner, manifest }
}
async function stage(id: string, owner: string, price = 100, selected = keys) {
  await query("select public.ranking_stage($1,$2,$3::jsonb) v", [
    id,
    owner,
    JSON.stringify(
      selected.map((key, n) => ({
        key,
        price: price + n,
        change: -5,
        changePct: -5,
        volume: n * 100,
        asOf: new Date().toISOString(),
      }))
    ),
  ])
}
async function publish(id: string, owner: string) {
  return query(
    "select public.ranking_publish($1,$2,clock_timestamp(),1234) v",
    [id, owner]
  )
}
beforeAll(async () => {
  await db.exec(
    "create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select null::uuid$$;"
  )
  for (const file of readdirSync("supabase/migrations")
    .filter(
      (name) =>
        name.endsWith(".sql") &&
        !name.endsWith("_ranking_collector_schedule.sql")
    )
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"))
  for (const [n, key] of keys.entries())
    await db.query(
      "insert into market_instruments(instrument_key,symbol,name,exchange,isin,kind,classification,lot_size,status,imported_at,generation) values($1,$2,$2,$3,$4,$5,'test',1,'active',now(),$6)",
      [
        key,
        `Company${n}`,
        n === 1 ? "BSE" : "NSE",
        key.split("|")[1],
        n === 2 ? "reit" : "equity",
        uuid(),
      ]
    )
  await db.exec(
    "insert into market_universe_sources(universe,source_url,effective_date,member_count) values('nifty500','https://example.test','2026-10-27',3);insert into market_universe_members values('nifty500','INE123A01010'),('nifty500','INE0FDU25010'),('nifty500','INE999A01010');"
  )
}, 60000)
afterAll(() => db.close())
describe.sequential("atomic ranking generations", () => {
  it("starts disabled, prevents concurrent owners and refuses incomplete publication", async () => {
    expect(await query("select enabled v from ranking_control")).toBe(false)
    const run = await begin()
    expect(run.manifest).toMatchObject({ expected: 3 })
    expect((await begin()).manifest).toBeNull()
    await stage(run.id, run.owner, 100, [keys[0]])
    await expect(publish(run.id, run.owner)).rejects.toThrow(
      "incomplete snapshot"
    )
    expect(
      await query(
        "select count(*)::int v from market_snapshots where published"
      )
    ).toBe(0)
    await stage(run.id, run.owner)
    await publish(run.id, run.owner)
  })
  it("pins prices and sorting to a generation and reports actual membership gaps", async () => {
    const previous = await query<string>(
      "select id v from market_snapshots where published"
    )
    const run = await begin()
    await stage(run.id, run.owner, 200)
    await publish(run.id, run.owner)
    const screen = (id: string) =>
      query<{
        data: { key: string; price: number; change: number }[]
        ranking: { coverage: object }
      }>(
        'select public.screen_market_generation($1,\'{"universe":"nifty500","companies":"true","sort":"volume"}\',1,20) v',
        [id]
      )
    const old = await screen(previous),
      next = await screen(run.id)
    expect(old.data[0]).toMatchObject({ key: keys[2], price: 102, change: -5 })
    expect(next.data[0]).toMatchObject({ key: keys[2], price: 202 })
    expect(next.data).toHaveLength(2)
    expect(next.ranking.coverage).toMatchObject({
      officialCount: 3,
      resolvedCount: 2,
      pricedCount: 2,
      missingISINs: ["INE999A01010"],
    })
  })
  it("rejects late writes after lease replacement and expires old generations", async () => {
    const old = await begin()
    await db.exec(
      "update ingestion_leases set expires_at=now()-interval '1 second'"
    )
    const current = await begin()
    await expect(stage(old.id, old.owner)).rejects.toThrow("lease expired")
    await expect(publish(old.id, old.owner)).rejects.toThrow("lease expired")
    await stage(current.id, current.owner)
    await publish(current.id, current.owner)
    const oldest = await query<string>(
      "select id v from market_snapshots where published order by completed_at limit 1"
    )
    const last = await begin()
    await stage(last.id, last.owner)
    await publish(last.id, last.owner)
    expect(
      await query(
        "select count(*)::int v from market_snapshots where published"
      )
    ).toBe(3)
    await expect(
      query("select public.screen_market_generation($1) v", [oldest])
    ).rejects.toThrow("generation expired")
  })
  it("keeps mutation RPCs inaccessible to browser roles", async () => {
    expect(
      await query(
        "select has_function_privilege('anon','public.ranking_begin(uuid,uuid)','execute') v"
      )
    ).toBe(false)
    expect(
      await query(
        "select has_function_privilege('authenticated','public.ranking_worker_config()','execute') v"
      )
    ).toBe(false)
    expect(
      await query(
        "select has_function_privilege('service_role','public.ranking_stage(uuid,uuid,jsonb)','execute') v"
      )
    ).toBe(true)
  })
  it("rejects legacy catalogue publishers before they can remove RR constituents", async () => {
    const old = uuid(),
      current = uuid()
    await db.query(
      "insert into ingestion_runs(id,job,catalogue_contract) values($1,'catalogue',1),($2,'catalogue',2)",
      [old, current]
    )
    await expect(
      query("select public.publish_catalogue($1) v", [old])
    ).rejects.toThrow("CATALOGUE_CLIENT_UPGRADE_REQUIRED")
    await expect(
      query("select public.publish_catalogue($1) v", [current])
    ).rejects.toThrow("incomplete exchange import")
    expect(
      await query(
        "select count(*)::int v from market_instruments where kind='reit' and status='active'"
      )
    ).toBe(1)
  })
})
