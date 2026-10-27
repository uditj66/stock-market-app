import { PGlite } from "@electric-sql/pglite"
import { readFileSync, readdirSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Account, PaperOrder, NotificationPage } from "../lib/stox/domain"

const db = new PGlite()
const key = "NSE_EQ|TEST"
let next = 0
const uuid = () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`
type Result = { data: Account; order: PaperOrder }
const account = async (user: string) =>
  (
    await db.query<{ value: Account }>(
      "select public.read_paper_account($1) value",
      [user]
    )
  ).rows[0].value
async function owner() {
  const user = uuid()
  await db.query("insert into auth.users values($1)", [user])
  return user
}
async function submit(
  user: string,
  side = "buy",
  quantity = 1,
  type = "limit",
  limit: number | null = 9000,
  price = 10000,
  id = uuid()
) {
  return (
    await db.query<{ value: Result }>(
      `select public.submit_paper_order($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp(),clock_timestamp(),clock_timestamp()) value`,
      [user, id, key, side, quantity, type, limit, price]
    )
  ).rows[0].value
}
async function match(id: string, price: number, old = false) {
  return (
    await db.query<{ value: string }>(
      `select public.match_paper_order($1,$2,clock_timestamp() - ($3::int * interval '120 seconds'),clock_timestamp(),clock_timestamp()) value`,
      [id, price, old ? 1 : 0]
    )
  ).rows[0].value
}
async function cancel(user: string, id: string) {
  return (
    await db.query<{ value: Result }>(
      "select public.cancel_paper_order($1,$2) value",
      [user, id]
    )
  ).rows[0].value
}
async function notifications(
  user: string,
  before: string | null = null,
  unread = false,
  limit = 20
) {
  return (
    await db.query<{ value: NotificationPage }>(
      "select public.list_order_notifications($1,$2,$3,$4) value",
      [user, limit, before, unread]
    )
  ).rows[0].value
}
async function edit(
  user: string,
  id: string,
  quantity: number,
  price: number,
  version = 0,
  requestId = uuid()
) {
  return (
    await db.query<{ value: Result }>(
      "select public.modify_paper_order($1,$2,$3,$4,$5,$6,null,null,null,null) value",
      [user, id, requestId, version, quantity, price]
    )
  ).rows[0].value
}
beforeAll(async () => {
  await db.exec(
    `create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth, public to authenticated,service_role;`
  )
  for (const migration of readdirSync("supabase/migrations")
    // pg_cron/pg_net are hosted extensions; the core generation migration is replayed here.
    .filter(
      (name) =>
        name.endsWith(".sql") &&
        !name.endsWith("_ranking_collector_schedule.sql")
    )
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"))
  await db.query(
    `insert into public.market_instruments(instrument_key,symbol,name,exchange,kind,classification,lot_size,status,imported_at,generation) values($1,'TEST','Test Ltd','NSE','equity','equity',1,'active',now(),$2)`,
    [key, uuid()]
  )
}, 60000)
afterAll(() => db.close())

async function convert(
  user: string,
  id: string,
  price = 10000,
  version = 0,
  requestId = uuid(),
  stale = false
) {
  return (
    await db.query<{ value: Result }>(
      "select public.convert_paper_order_to_market($1,$2,$3,$4,$5,clock_timestamp()-($6::int*interval '5 minutes'),clock_timestamp(),clock_timestamp()) value",
      [user, id, requestId, version, price, stale ? 1 : 0]
    )
  ).rows[0].value
}
describe.sequential("market conversion", () => {
  it("fills the same order once, releases its reservation, and preserves placement retries", async () => {
    const user = await owner(),
      id = uuid(),
      requestId = uuid()
    await submit(user, "buy", 2, "limit", 9000, 10000, id)
    const result = await convert(user, id, 11000, 0, requestId)
    expect(result.order).toMatchObject({
      id,
      orderType: "market",
      status: "filled",
      limitPricePaise: null,
      pricePaise: 11000,
      orderVersion: 1,
    })
    expect(result.data.reservedCashPaise).toBe(0)
    expect(result.data.cashPaise).toBe(10000000 - 22000)
    expect(result.data.trades).toHaveLength(1)
    await convert(user, id, 50000, 0, requestId, true)
    await submit(user, "buy", 2, "limit", 9000, 10000, id)
    expect((await account(user)).trades).toHaveLength(1)
    expect(
      (await notifications(user)).data.map((event) => event.kind).sort()
    ).toEqual(["executed", "modified", "placed"])
    await expect(convert(user, id, 10000, 1, requestId)).rejects.toThrow(
      "idempotency conflict"
    )
    const other = await owner()
    await expect(convert(other, id, 10000, 0, requestId)).rejects.toThrow(
      "order not found"
    )
  })
  it("rolls back stale observations, version conflicts, and insufficient available cash", async () => {
    const user = await owner()
    const { order: pending } = await submit(user, "buy", 1000, "limit", 9000)
    await expect(
      convert(user, pending.id, 10000, 0, uuid(), true)
    ).rejects.toThrow("stale quote or session")
    await expect(convert(user, pending.id, 10000, 1)).rejects.toThrow(
      "version changed"
    )
    await submit(user, "buy", 100, "limit", 9000)
    await expect(convert(user, pending.id, 10000)).rejects.toThrow(
      "insufficient cash"
    )
    const result = await account(user)
    expect(
      result.orders!.find((order) => order.id === pending.id)?.status
    ).toBe("open")
    expect(result.reservedCashPaise).toBe(9900000)
    expect(result.trades).toHaveLength(0)
  })
  it("excludes the converted sell reservation while preserving other sell reservations", async () => {
    const user = await owner()
    await submit(user, "buy", 4, "market", null)
    const first = await submit(user, "sell", 2, "limit", 12000)
    const second = await submit(user, "sell", 2, "limit", 12000)
    const result = await convert(user, first.order.id)
    expect(result.data.holdings[0]).toMatchObject({
      quantity: 2,
      reservedQuantity: 2,
    })
    expect(
      result.data.orders!.find((order) => order.id === second.order.id)?.status
    ).toBe("open")
  })
  it("never executes twice when cancellation or matching races with conversion", async () => {
    for (const action of ["cancel", "match"]) {
      const user = await owner()
      const pending = await submit(user, "buy", 2, "limit", 9000)
      await Promise.allSettled([
        convert(user, pending.order.id),
        action === "cancel"
          ? cancel(user, pending.order.id)
          : match(pending.order.id, 8900),
      ])
      const result = await account(user)
      expect(result.trades.length).toBeLessThanOrEqual(1)
      expect(result.reservedCashPaise).toBe(0)
      expect(result.orders![0].status).toMatch(/filled|cancelled/)
    }
  })
  it("keeps conversion functions and receipts server-only", async () => {
    const result = await db.query<{ allowed: boolean }>(
      "select has_function_privilege('authenticated','public.convert_paper_order_to_market(uuid,uuid,uuid,integer,bigint,timestamptz,timestamptz,timestamptz)','execute') allowed"
    )
    expect(result.rows[0].allowed).toBe(false)
    const read = await db.query<{ allowed: boolean }>(
      "select has_table_privilege('authenticated','public.paper_order_conversions','select') allowed"
    )
    expect(read.rows[0].allowed).toBe(false)
  })
  it("leaves the limit open when session evidence or owned shares are unavailable", async () => {
    const user = await owner()
    await submit(user, "buy", 2, "market", null)
    const pending = await submit(user, "sell", 2, "limit", 12000)
    await expect(
      db.query(
        "select public.convert_paper_order_to_market($1,$2,$3,0,10000,clock_timestamp(),clock_timestamp(),null)",
        [user, pending.order.id, uuid()]
      )
    ).rejects.toThrow("stale quote or session")
    await db.query(
      "update public.paper_holdings set quantity=1 where user_id=$1",
      [user]
    )
    await expect(convert(user, pending.order.id)).rejects.toThrow(
      "insufficient shares"
    )
    expect(
      (await account(user)).orders!.find(
        (order) => order.id === pending.order.id
      )?.status
    ).toBe("open")
  })
})
describe.sequential("durable paper orders", () => {
  it("accepts off-hours limits without observations but keeps market orders fail-closed", async () => {
    const user = await owner(),
      id = uuid()
    const result = await db.query<{ value: Result }>(
      "select public.submit_paper_order($1,$2,$3,'buy',2,'limit',9000,null,null,null,null) value",
      [user, id, key]
    )
    expect(result.rows[0].value.order.status).toBe("open")
    expect(result.rows[0].value.data.reservedCashPaise).toBe(18000)
    await expect(
      db.query(
        "select public.submit_paper_order($1,$2,$3,'buy',1,'market',null,null,null,null,null)",
        [user, uuid(), key]
      )
    ).rejects.toThrow("stale quote or session")
    expect((await notifications(user)).data.map((n) => n.kind)).toEqual([
      "placed",
    ])
  })
  it("records placed and executed atomically and deduplicates retries and terminal cancellation", async () => {
    const user = await owner(),
      id = uuid()
    await submit(user, "buy", 1, "market", null, 10000, id)
    await submit(user, "buy", 1, "market", null, 10000, id)
    await cancel(user, id)
    expect((await notifications(user)).data.map((n) => n.kind)).toEqual([
      "executed",
      "placed",
    ])
  })
  it("modifies reservations, records before/after values, and preserves original submission retries", async () => {
    const user = await owner(),
      id = uuid(),
      requestId = uuid()
    await submit(user, "buy", 2, "limit", 9000, 10000, id)
    const changed = await edit(user, id, 3, 8000, 0, requestId)
    expect(changed.order.orderVersion).toBe(1)
    expect(changed.data.reservedCashPaise).toBe(24000)
    expect(
      (await edit(user, id, 3, 8000, 0, requestId)).order.orderVersion
    ).toBe(1)
    const retry = await submit(user, "buy", 2, "limit", 9000, 10000, id)
    expect(retry.order.quantity).toBe(3)
    const events = (await notifications(user)).data
    expect(events.map((n) => n.kind)).toEqual(["modified", "placed"])
    expect(events[0].details.previous).toMatchObject({
      quantity: 2,
      limitPricePaise: 9000,
    })
    expect(events[0].details.order).toMatchObject({
      quantity: 3,
      limitPricePaise: 8000,
    })
    await expect(edit(user, id, 4, 8000, 0, requestId)).rejects.toThrow(
      "idempotency conflict"
    )
    await expect(edit(user, id, 4, 8000, 0)).rejects.toThrow(
      "order version changed"
    )
  })
  it("rejects unaffordable modifications without altering reservations or generating events", async () => {
    const user = await owner(),
      order = await submit(user)
    await expect(edit(user, order.order.id, 100000, 100000)).rejects.toThrow(
      "insufficient cash"
    )
    const current = await account(user)
    expect(current.orders![0].quantity).toBe(1)
    expect(current.reservedCashPaise).toBe(9000)
    expect((await notifications(user)).data).toHaveLength(1)
  })
  it("excludes the order's previous sell reservation when modifying and refuses overselling", async () => {
    const user = await owner()
    await submit(user, "buy", 4, "market", null, 10000)
    const sell = await submit(user, "sell", 2, "limit", 12000)
    expect(
      (await edit(user, sell.order.id, 4, 13000)).data.holdings[0]
        .reservedQuantity
    ).toBe(4)
    await expect(edit(user, sell.order.id, 5, 13000, 1)).rejects.toThrow(
      "insufficient shares"
    )
  })
  it("cannot modify terminal or other users' orders and refuses pre-edit observations", async () => {
    const user = await owner(),
      other = await owner(),
      order = await submit(user)
    // Keep the observation after placement but strictly before the edit.
    await db.query(
      "update public.paper_orders set created_at=clock_timestamp() - interval '2 seconds',match_after_at=clock_timestamp() - interval '2 seconds' where id=$1",
      [order.order.id]
    )
    const oldTime = (
      await db.query<{ value: string }>(
        "select (clock_timestamp() - interval '1 second')::text value"
      )
    ).rows[0].value
    await edit(user, order.order.id, 2, 8500)
    expect(
      (
        await db.query<{ value: string }>(
          "select public.match_paper_order($1,8000,$2,clock_timestamp(),clock_timestamp()) value",
          [order.order.id, oldTime]
        )
      ).rows[0].value
    ).toBe("open")
    await expect(edit(other, order.order.id, 1, 9000)).rejects.toThrow(
      "order not found"
    )
    await cancel(user, order.order.id)
    await expect(edit(user, order.order.id, 1, 9000, 1)).rejects.toThrow(
      "no longer open"
    )
  })
  it("a marketable modification waits for a post-edit observation and records execution exactly once", async () => {
    const user = await owner(),
      order = await submit(user),
      requestId = uuid()
    const args = [user, order.order.id, requestId, 0, 2, 11000]
    // Keep the supplied quote strictly before the edit, even on a coarse clock.
    await db.query(
      "select public.modify_paper_order($1,$2,$3,$4,$5,$6,10000,clock_timestamp() - interval '1 second',clock_timestamp(),clock_timestamp())",
      args
    )
    expect((await account(user)).trades).toHaveLength(0)
    await db.query(
      "select public.match_paper_order($1,10000,clock_timestamp(),clock_timestamp(),clock_timestamp())",
      [order.order.id]
    )
    await db.query(
      "select public.modify_paper_order($1,$2,$3,$4,$5,$6,null,null,null,null)",
      args
    )
    expect((await account(user)).trades).toHaveLength(1)
    expect((await notifications(user)).data.map((n) => n.kind)).toEqual([
      "executed",
      "modified",
      "placed",
    ])
  })
  it("paginates notifications and leaves arrivals after the read watermark unread", async () => {
    const user = await owner()
    await submit(user)
    await submit(user)
    await submit(user)
    const page = await notifications(user, null, false, 2)
    expect(page.data).toHaveLength(2)
    expect(page.nextCursor).toBe(page.data[1].id)
    const second = await notifications(user, page.nextCursor)
    expect(second.data).toHaveLength(1)
    expect(page.data.some((n) => n.id === second.data[0].id)).toBe(false)
    await submit(user)
    await db.query("select public.mark_order_notifications_read($1,null,$2)", [
      user,
      page.throughId,
    ])
    expect((await notifications(user, null, true)).data).toHaveLength(1)
    const unread = (await notifications(user, null, true)).data[0]
    await db.query("select public.mark_order_notifications_read($1,$2,null)", [
      user,
      unread.id,
    ])
    await db.query("select public.mark_order_notifications_read($1,$2,null)", [
      user,
      unread.id,
    ])
    expect((await notifications(user)).unreadCount).toBe(0)
  })
  it("restricts notification reads and RPCs to their owner and trusted backend", async () => {
    const user = await owner(),
      other = await owner()
    await submit(user)
    const notice = (await notifications(user)).data[0]
    await db.query("select public.mark_order_notifications_read($1,$2,null)", [
      other,
      notice.id,
    ])
    expect((await notifications(user)).unreadCount).toBe(1)
    await db.exec(
      `set role authenticated;set request.jwt.claim.sub='${other}';`
    )
    expect(
      (await db.query("select * from public.order_notifications")).rows
    ).toHaveLength(0)
    await expect(
      db.query("update public.order_notifications set read_at=now()")
    ).rejects.toThrow("permission denied")
    await expect(
      db.query("select public.list_order_notifications($1)", [user])
    ).rejects.toThrow("permission denied")
    await db.exec("reset role")
  })
  it("rejects incomplete durable limit and filled-order records", async () => {
    const user = await owner()
    await expect(
      db.query(
        "insert into public.paper_orders(id,user_id,instrument_key,side,order_type,quantity,status) values($1,$2,$3,'buy','limit',1,'open')",
        [uuid(), user, key]
      )
    ).rejects.toThrow("paper_limit_price_required")
    await expect(
      db.query(
        "insert into public.paper_orders(id,user_id,instrument_key,side,order_type,quantity,status,quote_at) values($1,$2,$3,'buy','market',1,'filled',now())",
        [uuid(), user, key]
      )
    ).rejects.toThrow("paper_fill_price_required")
  })
  it("reserves limit buys, fills at a better price, and keeps reserved cash in total cash", async () => {
    const user = await owner()
    const result = await submit(user, "buy", 2)
    expect(result.order.status).toBe("open")
    expect(result.data.cashPaise).toBe(10000000)
    expect(result.data.reservedCashPaise).toBe(18000)
    expect(result.data.availableCashPaise).toBe(9982000)
    expect(await match(result.order.id, 9001)).toBe("open")
    expect(await match(result.order.id, 8900)).toBe("filled")
    const value = await account(user)
    expect(value.cashPaise).toBe(9982200)
    expect(value.reservedCashPaise).toBe(0)
    expect(value.holdings[0]).toMatchObject({ quantity: 2, costPaise: 17800 })
    expect(value.trades[0].pricePaise).toBe(8900)
    expect(await match(result.order.id, 8800)).toBe("filled")
    expect((await account(user)).trades).toHaveLength(1)
  })
  it("executes marketable limits immediately and retries despite stale observations", async () => {
    const user = await owner(),
      id = uuid()
    const first = await submit(user, "buy", 1, "limit", 10000, 9900, id)
    expect(first.order.status).toBe("filled")
    const retry = await db.query<{ value: Result }>(
      `select public.submit_paper_order($1,$2,$3,'buy',1,'limit',10000,null,null,null,null) value`,
      [user, id, key]
    )
    expect(retry.rows[0].value.order).toEqual(first.order)
    await expect(
      submit(user, "buy", 2, "limit", 10000, 9900, id)
    ).rejects.toThrow("idempotency conflict")
    await expect(
      submit(user, "buy", 1, "limit", 10001, 9900, id)
    ).rejects.toThrow("idempotency conflict")
  })
  it("reserves sell shares and protects both market and limit orders from overselling", async () => {
    const user = await owner()
    await submit(user, "buy", 3, "market", null, 10000)
    const sell = await submit(user, "sell", 2, "limit", 11000)
    expect(sell.data.holdings[0].reservedQuantity).toBe(2)
    await expect(submit(user, "sell", 2, "market", null)).rejects.toThrow(
      "insufficient shares"
    )
    await expect(submit(user, "sell", 2, "limit", 12000)).rejects.toThrow(
      "insufficient shares"
    )
    expect(await match(sell.order.id, 10999)).toBe("open")
    expect(await match(sell.order.id, 11100)).toBe("filled")
    expect((await account(user)).holdings[0].quantity).toBe(1)
    expect((await account(user)).trades[0].realisedPaise).toBe(2200)
  })
  it("checks available cash for every path, including the legacy market RPC", async () => {
    const user = await owner()
    const pending = await submit(user, "buy", 1000, "limit", 9000)
    await expect(
      submit(user, "buy", 101, "market", null, 10000)
    ).rejects.toThrow("insufficient cash")
    await expect(
      db.query(
        "select public.execute_paper_trade($1,$2,$3,'buy',101,100,now())",
        [user, uuid(), key]
      )
    ).rejects.toThrow("insufficient cash")
    await cancel(user, pending.order.id)
    expect(
      (await submit(user, "buy", 101, "market", null, 10000)).order.status
    ).toBe("filled")
  })
  it("cancellation is idempotent, isolates owners, and makes later ticks harmless", async () => {
    const user = await owner(),
      other = await owner()
    const pending = await submit(user)
    await expect(cancel(other, pending.order.id)).rejects.toThrow(
      "order not found"
    )
    const result = await cancel(user, pending.order.id)
    expect(result.order.status).toBe("cancelled")
    expect(result.data.reservedCashPaise).toBe(0)
    expect((await cancel(user, pending.order.id)).data.revision).toBe(
      result.data.revision
    )
    expect(await match(pending.order.id, 8000)).toBe("cancelled")
    expect((await account(user)).trades).toHaveLength(0)
  })
  it("a fill wins before cancellation without undoing the trade", async () => {
    const user = await owner(),
      pending = await submit(user)
    await match(pending.order.id, 9000)
    expect((await cancel(user, pending.order.id)).order.status).toBe("filled")
    expect((await account(user)).trades).toHaveLength(1)
  })
  it("never fills from stale, future, or pre-placement observations", async () => {
    const user = await owner(),
      pending = await submit(user)
    expect(await match(pending.order.id, 8000, true)).toBe("open")
    for (const observation of [
      "clock_timestamp()+interval '20 seconds'",
      "clock_timestamp()-interval '1 second'",
    ])
      expect(
        (
          await db.query<{ value: string }>(
            `select public.match_paper_order($1,8000,${observation},clock_timestamp(),clock_timestamp()) value`,
            [pending.order.id]
          )
        ).rows[0].value
      ).toBe("open")
    expect((await account(user)).reservedCashPaise).toBe(9000)
  })
  it("rejects newly ineligible listings and releases reservations", async () => {
    const user = await owner(),
      pending = await submit(user)
    await db.query(
      "update public.market_instruments set status='suspended' where instrument_key=$1",
      [key]
    )
    expect(await match(pending.order.id, 8000)).toBe("rejected")
    expect((await account(user)).reservedCashPaise).toBe(0)
    await db.query(
      "update public.market_instruments set status='active' where instrument_key=$1",
      [key]
    )
  })
  it("increments revisions for watchlists and prevents direct client mutations", async () => {
    const user = await owner(),
      initial = await account(user)
    const updated = await db.query<{ value: Account }>(
      "select public.update_paper_watchlist($1,$2,true) value",
      [user, key]
    )
    expect(updated.rows[0].value.revision).toBeGreaterThan(initial.revision!)
    await db.exec(
      `set role authenticated; set request.jwt.claim.sub='${user}';`
    )
    expect(
      (await db.query("select * from public.paper_orders")).rows
    ).toHaveLength(0)
    await expect(
      db.query("select public.cancel_paper_order($1,$2)", [user, uuid()])
    ).rejects.toThrow("permission denied")
    await expect(
      db.query("insert into public.paper_orders(id) values($1)", [uuid()])
    ).rejects.toThrow("permission denied")
    await db.exec("reset role")
  })
  it("serializes competing reservations and a simultaneous fill/cancel", async () => {
    const user = await owner()
    const competing = await Promise.allSettled([
      submit(user, "buy", 600, "limit", 10000, 11000),
      submit(user, "buy", 600, "limit", 10000, 11000),
    ])
    expect(
      competing.filter((result) => result.status === "fulfilled")
    ).toHaveLength(1)
    const pending = (await account(user)).orders!.find(
      (o) => o.status === "open"
    )!
    await Promise.all([match(pending.id, 9900), cancel(user, pending.id)])
    const result = await account(user)
    expect(result.reservedCashPaise).toBe(0)
    expect(result.orders!.find((o) => o.id === pending.id)?.status).toMatch(
      /filled|cancelled/
    )
    expect(result.trades.length).toBeLessThanOrEqual(1)
    expect(result.cashPaise).toBe(result.trades.length ? 4060000 : 10000000)
  })
  it("does not let a late REST response overwrite a newer live tick", async () => {
    const ownerId = uuid()
    const first = {
      key,
      price: 99,
      source: "upstox",
      verifiedTime: true,
      asOf: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
    }
    await db.query("select public.publish_live_quotes($1)", [
      JSON.stringify({ [key]: first }),
    ])
    await db.query(
      "update public.market_quotes set lease_owner=$1 where instrument_key=$2",
      [ownerId, key]
    )
    await db.query("select public.finish_quotes($1,$2)", [
      ownerId,
      JSON.stringify({
        [key]: {
          ...first,
          price: 120,
          asOf: new Date(Date.now() - 10000).toISOString(),
        },
      }),
    ])
    expect(
      (
        await db.query<{ payload: { price: number } }>(
          "select payload from public.market_quotes where instrument_key=$1",
          [key]
        )
      ).rows[0].payload.price
    ).toBe(99)
  })
})
