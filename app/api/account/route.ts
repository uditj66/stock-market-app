import { z } from "zod"
import { authenticated, AppError, failure } from "@/lib/stox/server"
import { analytics, type Account } from "@/lib/stox/domain"
import { quotes } from "@/lib/stox/market-server"
import { resolveInstrument, instrumentsByKeys } from "@/lib/stox/market-server"

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticated(request)
    const { data, error } = await db.rpc("read_paper_account", {
      p_user: user.id,
    })
    if (error)
      throw new AppError(
        "DATABASE_ERROR",
        "Could not load your account. Confirm the database migration is installed.",
        503
      )
    // A failed valuation must never prevent access to balances or trade history.
    try {
      const result = analytics(
        data as Account,
        await quotes((data as Account).holdings.map((h) => h.key))
      )
      if (result.total != null) {
        const { data: snapshot } = await db.rpc("record_valuation", {
          p_user: user.id,
          p_value: result.total / 100,
        })
        if (snapshot) data.snapshots = snapshot
      }
    } catch {
      /* The client marks missing valuations as incomplete. */
    }
    const metadata = await instrumentsByKeys([
      ...new Set([
        ...(data as Account).holdings.map((h) => h.key),
        ...(data as Account).watchlist,
        ...(data as Account).trades.map((t) => t.key),
      ]),
    ])
    return Response.json(
      { data, instruments: metadata },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  } catch (error) {
    return failure(error)
  }
}

const orderSchema = z.object({
  key: z.string().max(100),
  side: z.enum(["buy", "sell"]),
  quantity: z.number().int().positive().max(100000),
  id: z.string().uuid(),
})
const watchSchema = z.object({ key: z.string().max(100), saved: z.boolean() })

export async function POST(request: Request) {
  try {
    const { db, user } = await authenticated(request)
    const body = await request.json()
    if (body.action === "watchlist") {
      const parsed = watchSchema.safeParse(body)
      if (!parsed.success || !(await resolveInstrument(parsed.data.key)))
        throw new AppError("INVALID_INPUT", "Choose a supported instrument.")
      const { error } = await db.rpc("set_watchlist", {
        p_user: user.id,
        p_key: parsed.data.key,
        p_saved: parsed.data.saved,
      })
      if (error)
        throw new AppError(
          "DATABASE_ERROR",
          "Could not update your watchlist.",
          503
        )
      return Response.json({ ok: true })
    }
    if (body.action !== "trade")
      throw new AppError("INVALID_INPUT", "Unknown account action.")
    const parsed = orderSchema.safeParse(body)
    if (!parsed.success)
      throw new AppError(
        "INVALID_INPUT",
        "Enter a supported stock, side, and positive whole-share quantity."
      )
    const order = parsed.data
    const instrument = await resolveInstrument(order.key)
    // Return an existing result before revalidating a changing market session.
    const { data: existing } = await db
      .from("paper_trades")
      .select("id,instrument_key,side,quantity")
      .eq("user_id", user.id)
      .eq("id", order.id)
      .maybeSingle()
    if (existing) {
      if (
        existing.instrument_key !== order.key ||
        existing.side !== order.side ||
        existing.quantity !== order.quantity
      )
        throw new AppError(
          "IDEMPOTENCY_CONFLICT",
          "This order ID was already used for another request.",
          409
        )
      return Response.json({ ok: true, duplicate: true })
    }
    if (
      !instrument ||
      instrument.kind === "index" ||
      instrument.lotSize !== 1 ||
      instrument.status === "suspended" ||
      (order.side === "buy" && instrument.status !== "active")
    )
      throw new AppError(
        "INVALID_INPUT",
        "This listing is currently research-only."
      )
    const { data: budget } = await db.rpc("consume_request_budget", {
      p_bucket: `order:${user.id}`,
      p_limit: 20,
    })
    if (!budget)
      throw new AppError(
        "RATE_LIMIT",
        "Too many order attempts. Please wait a minute.",
        429
      )
    const { provider } = await import("@/lib/stox/server")
    const session = await provider(`/v2/market/status/${instrument.exchange}`)
    if (session.data?.status !== "NORMAL_OPEN")
      throw new AppError(
        "MARKET_CLOSED",
        `Paper orders are available only during the regular ${instrument.exchange} session.`,
        409
      )
    const quote = (await quotes([order.key]))[order.key]
    if (
      !quote ||
      !quote.verifiedTime ||
      quote.price == null ||
      quote.price <= 0 ||
      Date.now() - Date.parse(quote.receivedAt) > 15000 ||
      Date.now() - Date.parse(quote.asOf) > 60000 ||
      Date.parse(quote.asOf) > Date.now() + 10000
    )
      throw new AppError(
        "STALE_QUOTE",
        "A current market quote is required. Refresh and retry.",
        409
      )
    const { error } = await db.rpc("execute_paper_trade", {
      p_user: user.id,
      p_id: order.id,
      p_key: order.key,
      p_side: order.side,
      p_quantity: order.quantity,
      p_price: quote.price,
      p_quote_at: quote.asOf,
    })
    if (error)
      throw new AppError(
        "ORDER_REJECTED",
        error.message.includes("cash")
          ? "Insufficient virtual cash."
          : error.message.includes("shares")
            ? "You cannot sell more shares than you own."
            : "The paper order could not be executed. Please refresh and retry.",
        409
      )
    return Response.json({ ok: true })
  } catch (error) {
    if (error instanceof SyntaxError)
      return failure(new AppError("INVALID_INPUT", "Invalid request body."))
    return failure(error)
  }
}
