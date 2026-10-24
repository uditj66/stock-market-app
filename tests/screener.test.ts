import { PGlite } from "@electric-sql/pglite"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { queryFilters } from "../lib/stox/query"
import {
  groupScreenRows,
  readScreenDraft,
  screenDefaults,
  screenErrors,
  screenParams,
  selectScreenPreset,
} from "../lib/stox/screener"
import { listing, bseListing } from "./fixtures"
import type { ScreenRow } from "../lib/stox/catalogue"
const db = new PGlite()
const snapshot = "00000000-0000-4000-8000-000000000700"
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
  await db.exec(
    "revoke execute on function public.screen_market(jsonb,integer,integer) from public,anon,authenticated; grant execute on function public.screen_market(jsonb,integer,integer) to service_role;"
  )
  await db.exec(
    readFileSync(
      "supabase/migrations/20261023193000_screener_controls.sql",
      "utf8"
    )
  )
  await db.exec(`insert into public.market_instruments(instrument_key,symbol,name,exchange,isin,kind,classification,lot_size,status,imported_at,generation)
    select exchange||'_EQ|'||n, 'STOCK'||lpad(n::text,3,'0'), 'Company '||lpad(n::text,3,'0'), exchange, 'ISIN'||n, 'equity','EQ',1,'active',now(),gen_random_uuid()
    from generate_series(1,130) n cross join (values ('NSE'),('BSE')) e(exchange);
    insert into public.company_fundamentals(isin,pe,pb,roe,roce,sector) select 'ISIN'||n,case when n%3=0 then null else n-60 end,case when n%3=0 then null else n/10.0 end,case when n%3=0 then null else n-70 end,case when n%3=0 then null else n-50 end,'Bank' from generate_series(1,130) n;
    update public.company_fundamentals set pe=case when isin='ISIN1' then 0 end,pb=case when isin='ISIN2' then 0 end,roe=case when isin='ISIN4' then 0 end,roce=case when isin='ISIN5' then 0 end where isin in ('ISIN1','ISIN2','ISIN4','ISIN5');
    insert into public.ingestion_runs(id,job) values('${snapshot}','snapshot');
    insert into public.market_snapshots(id,expected,published,completed_at) values('${snapshot}',260,true,now());
    insert into public.snapshot_quotes(snapshot_id,instrument_key,price,change_pct,volume,observed_at,fetched)
    select '${snapshot}',instrument_key,case when split_part(instrument_key,'|',2)::int%10=0 then null else split_part(instrument_key,'|',2)::int end,split_part(instrument_key,'|',2)::int-65,case when split_part(instrument_key,'|',2)::int%10=0 then null else split_part(instrument_key,'|',2)::int*100 end,now(),true from public.market_instruments;`)
}, 60000)
afterAll(() => db.close())
async function screen(filters: object, page = 1, size = 50) {
  return (
    await db.query<{
      r: { data: ScreenRow[]; total: number; page: number; pageSize: number }
    }>("select public.screen_market($1::jsonb,$2,$3) r", [
      JSON.stringify(filters),
      page,
      size,
    ])
  ).rows[0].r
}
describe("Screener query and PostgreSQL contract", () => {
  it("keeps UI defaults separate from legacy query defaults and maps aliases", () => {
    expect(readScreenDraft(new URLSearchParams())).toMatchObject({
      exchange: "NSE",
      sort: "volume",
      direction: "desc",
      pageSize: "50",
    })
    expect(queryFilters(new URLSearchParams())).toEqual({})
    expect(
      readScreenDraft(
        new URLSearchParams("pageSize=&sort=&direction=&page=&universe=")
      )
    ).toEqual(screenDefaults)
    expect(readScreenDraft(new URLSearchParams("exchange="))).toMatchObject({
      exchange: "both",
    })
    expect(
      queryFilters(
        new URLSearchParams(
          "exchange=both&pageSize=100&sort=pb&direction=desc&hasFinancialData=true"
        )
      )
    ).toMatchObject({
      exchange: "",
      pageSize: 100,
      sort: "pb",
      direction: "desc",
      hasFinancialData: "true",
    })
    expect(readScreenDraft(new URLSearchParams("sort=losers"))).toMatchObject({
      sort: "change",
      direction: "asc",
    })
    expect(() => queryFilters(new URLSearchParams("pageSize=500"))).toThrow()
    expect(() =>
      queryFilters(new URLSearchParams("direction=random"))
    ).toThrow()
  })
  it("validates intermediate numeric input and crossed ranges before requests", () => {
    expect(screenErrors({ ...screenDefaults, priceMin: "-" })).toHaveProperty(
      "priceMin"
    )
    expect(
      screenErrors({ ...screenDefaults, priceMin: "10", priceMax: "5" })
    ).toHaveProperty("priceMax")
    expect(
      screenErrors({ ...screenDefaults, peMin: "-2", peMax: "0" })
    ).toEqual({})
    expect(
      readScreenDraft(
        new URLSearchParams(screenParams({ ...screenDefaults, q: "bank" }))
      )
    ).toMatchObject({ q: "bank" })
  })
  it("deselects presets without losing independent filters and groups without losing exchange rows", () => {
    const value = selectScreenPreset(
      { ...screenDefaults, sector: "Bank" },
      "value"
    )
    expect(value).toMatchObject({
      hasFinancialData: "true",
      peMax: "25",
      sector: "Bank",
      preset: "value",
    })
    expect(selectScreenPreset(value, "")).toMatchObject({
      sector: "Bank",
      sort: "volume",
    })
    expect(selectScreenPreset(value, "").peMax).toBeUndefined()
    const a = { ...listing, price: 1 } as ScreenRow,
      b = { ...bseListing, price: 2 } as ScreenRow,
      c = { ...a, key: "other", isin: null } as ScreenRow
    const groups = groupScreenRows([a, c, b], true)
    expect(groups.map((g) => g.map((r) => r.key))).toEqual([
      [a.key, b.key],
      [c.key],
    ])
    expect(groups[0].map((r) => r.price)).toEqual([1, 2])
  })
  it("sorts globally before paging, caps to 100 and preserves ordered aggregation", async () => {
    const filters = { exchange: "NSE", sort: "volume", direction: "desc" }
    const one = await screen(filters, 1, 50),
      two = await screen(filters, 2, 50),
      three = await screen(filters, 3, 50)
    expect(one.total).toBe(130)
    expect([one.data.length, two.data.length, three.data.length]).toEqual([
      50, 50, 30,
    ])
    expect(one.data[0].volume).toBe(12900)
    const all = [...one.data, ...two.data, ...three.data]
    expect(new Set(all.map((r) => r.key)).size).toBe(130)
    expect(all.slice(-13).every((r) => r.volume === null)).toBe(true)
    const hundred = await screen(filters, 1, 100),
      remaining = await screen(filters, 2, 100)
    expect(hundred.data).toHaveLength(100)
    expect(remaining.data).toHaveLength(30)
    expect((await screen(filters, 1, 25)).data).toHaveLength(25)
    expect((await screen(filters, 1, 1000)).pageSize).toBe(100)
    expect((await screen(filters, 9, 25)).data).toEqual([])
  })
  it("keeps nulls last in either direction, supports every ratio and legacy aliases", async () => {
    for (const sort of [
      "price",
      "change",
      "volume",
      "pe",
      "pb",
      "roe",
      "roce",
      "name",
    ])
      for (const direction of ["asc", "desc"]) {
        const result = await screen(
          { exchange: "NSE", sort, direction },
          1,
          100
        )
        const rest = await screen({ exchange: "NSE", sort, direction }, 2, 100)
        const all = [...result.data, ...rest.data]
        expect(all).toHaveLength(130)
        const field = sort === "change" ? "changePct" : sort
        const firstNull = all.findIndex(
          (r) => r[field as keyof ScreenRow] == null
        )
        if (firstNull >= 0)
          expect(
            all
              .slice(firstNull)
              .every((r) => r[field as keyof ScreenRow] == null)
          ).toBe(true)
        const values = all
          .map((r) => r[field as keyof ScreenRow])
          .filter((x) => x != null) as (string | number)[]
        const expected = [...values].sort((a, b) =>
          typeof a === "string"
            ? a.localeCompare(String(b))
            : Number(a) - Number(b)
        )
        if (direction === "desc") expected.reverse()
        expect(values, sort + direction).toEqual(expected)
      }
    expect(
      (await screen({ exchange: "NSE", sort: "gainers" })).data[0].changePct
    ).toBe(65)
    expect(
      (await screen({ exchange: "NSE", sort: "losers" })).data[0].changePct
    ).toBe(-64)
  })
  it("filters financial availability without treating zero or negatives as missing", async () => {
    const all = await screen({ hasFinancialData: "true" }, 1, 100)
    expect(all.total).toBe(174)
    for (const n of [1, 2, 4, 5]) {
      const onlyOneRatio = await screen({
        q: `STOCK${String(n).padStart(3, "0")}`,
        hasFinancialData: "true",
        exchange: "NSE",
      })
      expect(onlyOneRatio.total).toBe(1)
      expect(
        [
          onlyOneRatio.data[0].pe,
          onlyOneRatio.data[0].pb,
          onlyOneRatio.data[0].roe,
          onlyOneRatio.data[0].roce,
        ].filter((v) => v != null)
      ).toEqual([0])
    }
    expect(
      all.data.every((r) => [r.pe, r.pb, r.roe, r.roce].some((v) => v != null))
    ).toBe(true)
    expect((await screen({ hasFinancialData: "false" })).total).toBe(260)
    expect(
      (await screen({ exchange: "BSE", hasFinancialData: "true" })).total
    ).toBe(87)
    expect(
      (await screen({ exchange: "NSE", peMin: "-1", peMax: "0" })).data.some(
        (r) => r.pe === -1
      )
    ).toBe(true)
  })
  it("orders ties deterministically across exchanges and retains backend-only privileges", async () => {
    const result = await screen({ sort: "volume", direction: "desc" }, 1, 25)
    expect(result.data.slice(0, 2).map((r) => r.exchange)).toEqual([
      "BSE",
      "NSE",
    ])
    const access = await db.query<{ anon: boolean; service: boolean }>(
      "select has_function_privilege('anon','public.screen_market(jsonb,integer,integer)','execute') as anon,has_function_privilege('service_role','public.screen_market(jsonb,integer,integer)','execute') as service"
    )
    expect(access.rows[0]).toEqual({ anon: false, service: true })
  })
})
