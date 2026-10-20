import { PGlite } from "@electric-sql/pglite"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const db = new PGlite()
const first = "00000000-0000-4000-8000-000000000001",
  second = "00000000-0000-4000-8000-000000000002"
let orderNumber = 10
const orderId = () =>
  `00000000-0000-4000-8000-${String(++orderNumber).padStart(12, "0")}`
const buy = (
  user: string,
  id: string,
  quantity: number,
  price: number,
  side = "buy"
) =>
  db.query(
    "select public.execute_paper_trade($1,$2,'NSE_EQ|INE002A01018',$3,$4,$5,now())",
    [user, id, side, quantity, price]
  )

beforeAll(async () => {
  await db.exec(
    `create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth, public to authenticated,service_role; insert into auth.users values('${first}'),('${second}');`
  )
  await db.exec(readFileSync("supabase/migrations/001_stox.sql", "utf8"))
}, 60000)
afterAll(async () => {
  await db.close()
})

describe.sequential("database migration and security", () => {
  it("allocates rounded remaining cost correctly through partial and complete sales", async () => {
    const owner = "00000000-0000-4000-8000-000000000003"
    await db.query("insert into auth.users(id)values($1)", [owner])
    await buy(owner, orderId(), 3, 1.23)
    await buy(owner, orderId(), 1, 2, "sell")
    const holding = await db.query<{ quantity: number; cost: string }>(
      "select quantity,cost from public.paper_holdings where user_id=$1",
      [owner]
    )
    expect(holding.rows[0]).toEqual({ quantity: 2, cost: "2.46" })
    await buy(owner, orderId(), 2, 2, "sell")
    const account = await db.query<{ cash: string }>(
      "select cash from public.paper_accounts where user_id=$1",
      [owner]
    )
    expect(account.rows[0].cash).toBe("100002.31")
    expect(
      (
        await db.query("select * from public.paper_holdings where user_id=$1", [
          owner,
        ])
      ).rows
    ).toHaveLength(0)
  })
  it("initializes capital and persists idempotent trades atomically", async () => {
    await db.query("select public.read_paper_account($1)", [first])
    const id = orderId()
    await buy(first, id, 10, 100)
    await buy(first, id, 10, 100)
    const { rows } = await db.query<{ cash: string }>(
      "select cash from public.paper_accounts where user_id=$1",
      [first]
    )
    expect(Number(rows[0].cash)).toBe(99000)
    await expect(buy(first, id, 11, 100)).rejects.toThrow(
      "idempotency conflict"
    )
    await buy(first, orderId(), 4, 120, "sell")
    const holding = await db.query<{ quantity: number; cost: string }>(
      "select quantity,cost from public.paper_holdings where user_id=$1",
      [first]
    )
    expect(holding.rows[0].quantity).toBe(6)
    expect(Number(holding.rows[0].cost)).toBe(600)
  })
  it("does not overspend on competing requests and rolls back rejected orders", async () => {
    await db.query("select public.read_paper_account($1)", [second])
    const results = await Promise.allSettled([
      buy(second, orderId(), 7, 10000),
      buy(second, orderId(), 7, 10000),
    ])
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    const account = await db.query<{ cash: string }>(
      "select cash from public.paper_accounts where user_id=$1",
      [second]
    )
    expect(Number(account.rows[0].cash)).toBe(30000)
    await expect(buy(second, orderId(), 8, 10000, "sell")).rejects.toThrow(
      "shares"
    )
  })
  it("denies cross-user reads, direct writes, and privileged RPC execution", async () => {
    await db.exec(
      `set role authenticated; set request.jwt.claim.sub='${first}';`
    )
    const rows = await db.query<{ user_id: string }>(
      "select user_id from public.paper_accounts"
    )
    expect(rows.rows.map((r) => r.user_id)).toEqual([first])
    await expect(
      db.query("update public.paper_accounts set cash=99999999")
    ).rejects.toThrow("permission denied")
    await expect(db.query("delete from public.paper_trades")).rejects.toThrow(
      "permission denied"
    )
    await expect(
      db.query("select public.read_paper_account($1)", [second])
    ).rejects.toThrow("permission denied")
    await db.exec("reset role")
  })
  it("leases shared cache refreshes and enforces a shared request budget", async () => {
    const claim = await db.query<{ result: { claimed: boolean } }>(
      "select public.claim_market_cache('quotes',10) as result"
    )
    expect(claim.rows[0].result.claimed).toBe(true)
    const secondClaim = await db.query<{ result: { claimed: boolean } }>(
      "select public.claim_market_cache('quotes',10) as result"
    )
    expect(secondClaim.rows[0].result.claimed).toBe(false)
    await db.exec("select public.finish_market_cache('quotes','{\"test\":1}')")
    const budgets = await db.query<{ result: boolean }>(
      "select public.consume_request_budget('test',2) as result from generate_series(1,3)"
    )
    expect(budgets.rows.map((r) => r.result)).toEqual([true, true, false])
  })
})
