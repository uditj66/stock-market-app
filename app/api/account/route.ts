import { after } from "next/server"
import { z } from "zod"
import { authenticated, AppError, failure } from "@/lib/stox/server"
import { analytics, type Account } from "@/lib/stox/domain"
import {
  quotes,
  resolveInstrument,
  instrumentsByKeys,
  marketSession,
} from "@/lib/stox/market-server"
import { isCurrentQuote } from "@/lib/stox/quote-freshness"

function response(data: unknown, started: number, timings: string[] = []) {
  return Response.json(data, {
    headers: {
      "Cache-Control": "private, no-store",
      "Server-Timing": [
        ...timings,
        `total;dur=${(performance.now() - started).toFixed(1)}`,
      ].join(", "),
    },
  })
}
export async function GET(request: Request) {
  const started = performance.now()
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
    const light = new URL(request.url).searchParams.get("light") === "1"
    if (light) return response({ data }, started)
    // Valuation is independent of the account read and must never block it.
    after(async () => {
      try {
        const result = analytics(
          data as Account,
          await quotes((data as Account).holdings.map((h) => h.key))
        )
        if (result.total != null && result.fresh)
          await db.rpc("record_valuation", {
            p_user: user.id,
            p_value: result.total / 100,
          })
      } catch {
        /* Missing or stale valuation remains incomplete. */
      }
    })
    const account = data as Account
    const metadata = await instrumentsByKeys([
      ...new Set([
        ...account.holdings.map((h) => h.key),
        ...account.watchlist,
        ...account.trades.map((t) => t.key),
        ...(account.orders ?? []).map((o) => o.key),
      ]),
    ])
    return response({ data, instruments: metadata }, started)
  } catch (error) {
    return failure(error)
  }
}
const orderSchema = z
  .object({
    key: z.string().min(1).max(100),
    side: z.enum(["buy", "sell"]),
    quantity: z.number().int().positive().max(100000),
    id: z.string().uuid(),
    orderType: z.enum(["market", "limit"]).default("market"),
    limitPricePaise: z.number().int().positive().max(1000000000).optional(),
  })
  .superRefine((o, ctx) => {
    if ((o.orderType === "limit") !== (o.limitPricePaise !== undefined))
      ctx.addIssue({
        code: "custom",
        message:
          "Limit orders require a whole-paise price; market orders cannot specify one.",
      })
  })
const watchSchema = z.object({
  key: z.string().min(1).max(100),
  saved: z.boolean(),
})
const cancelSchema = z.object({ id: z.string().uuid() })
const conversionSchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  expectedVersion: z.number().int().min(0),
})
const modifySchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  expectedVersion: z.number().int().min(0),
  quantity: z.number().int().positive().max(100000),
  limitPricePaise: z.number().int().positive().max(1000000000),
})
async function observation(
  exchange: "NSE" | "BSE",
  key: string,
  strict: boolean
) {
  const deadline = strict ? undefined : Date.now() + 1500
  try {
    const [session, currentQuotes] = strict
      ? await Promise.all([marketSession(exchange), quotes([key])])
      : ([await marketSession(exchange, { deadline }), null] as const)
    if (session?.status !== "NORMAL_OPEN") {
      if (strict)
        throw new AppError(
          "MARKET_CLOSED",
          `Paper market orders are available only during the regular ${exchange} session.`,
          409
        )
      return {
        fields: {
          p_price_paise: null,
          p_quote_at: null,
          p_received_at: null,
          p_session_at: null,
        },
        queueReason: session ? "waiting_for_session" : "waiting_for_data",
      }
    }
    const quote = (currentQuotes ?? (await quotes([key], { deadline })))[key]
    if (!isCurrentQuote(quote))
      throw new AppError(
        "STALE_QUOTE",
        "A current market quote is required. Refresh and retry.",
        409
      )
    return {
      fields: {
        p_price_paise: Math.round(quote.price! * 100),
        p_quote_at: quote.asOf,
        p_received_at: quote.receivedAt,
        p_session_at: session.asOf,
      },
      queueReason: null,
    }
  } catch (error) {
    if (strict) throw error
    return {
      fields: {
        p_price_paise: null,
        p_quote_at: null,
        p_received_at: null,
        p_session_at: null,
      },
      queueReason: "waiting_for_data",
    }
  }
}
function orderError(message: string): never {
  throw new AppError(
    message.includes("idempotency") ? "IDEMPOTENCY_CONFLICT" : "ORDER_REJECTED",
    message.includes("cash")
      ? "Insufficient available virtual cash."
      : message.includes("shares")
        ? "Insufficient available shares. Some may be reserved for open orders."
        : message.includes("idempotency")
          ? "This order ID was already used for another request."
          : message.includes("not found")
            ? "Order not found."
            : message.includes("version") || message.includes("no longer open")
              ? "This order changed or is no longer open. Refresh and review it before trying again."
              : "The paper order could not be completed. Refresh and retry.",
    409
  )
}
export async function POST(request: Request) {
  const started = performance.now()
  try {
    const { db, user } = await authenticated(request)
    const authTime = performance.now() - started
    const body = await request.json()
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new AppError("INVALID_INPUT", "Invalid request body.")
    if (body.action === "watchlist") {
      const parsed = watchSchema.safeParse(body)
      if (!parsed.success || !(await resolveInstrument(parsed.data.key)))
        throw new AppError("INVALID_INPUT", "Choose a supported instrument.")
      const { data, error } = await db.rpc("update_paper_watchlist", {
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
      return response({ ok: true, data }, started)
    }
    if (body.action === "cancel") {
      const parsed = cancelSchema.safeParse(body)
      if (!parsed.success)
        throw new AppError("INVALID_INPUT", "Choose a valid order.")
      const { data, error } = await db.rpc("cancel_paper_order", {
        p_user: user.id,
        p_id: parsed.data.id,
      })
      if (error) orderError(error.message)
      return response(data, started)
    }
    if (body.action === "convertToMarket") {
      const parsed = conversionSchema.safeParse(body)
      if (!parsed.success)
        throw new AppError("INVALID_INPUT", "Choose a valid order and version.")
      const edit = parsed.data
      const args = {
        p_user: user.id,
        p_id: edit.id,
        p_request_id: edit.requestId,
        p_expected_version: edit.expectedVersion,
      }
      // An acknowledged retry must work even after the exchange closes or quotes go stale.
      const replay = await db.rpc("replay_paper_conversion", args)
      if (replay.error) orderError(replay.error.message)
      if (replay.data) return response(replay.data, started)
      const { data: existing, error: lookupError } = await db
        .from("paper_orders")
        .select("instrument_key,side,status,order_type,order_version")
        .eq("user_id", user.id)
        .eq("id", edit.id)
        .maybeSingle()
      if (lookupError)
        throw new AppError(
          "DATABASE_ERROR",
          "Could not check your order. Retry with the same request.",
          503
        )
      if (!existing) orderError("order not found")
      if (
        existing.status !== "open" ||
        existing.order_type !== "limit" ||
        existing.order_version !== edit.expectedVersion
      )
        orderError("order version changed")
      const { data: budget, error: budgetError } = await db.rpc(
        "consume_request_budget",
        { p_bucket: `order:${user.id}`, p_limit: 20 }
      )
      if (budgetError || !budget)
        throw new AppError(
          "RATE_LIMIT",
          "Too many order changes. Please wait a minute.",
          429
        )
      const instrument = await resolveInstrument(existing.instrument_key)
      if (
        !instrument ||
        instrument.kind === "index" ||
        instrument.kind === "reit" ||
        instrument.lotSize !== 1 ||
        instrument.status === "suspended" ||
        (existing.side === "buy" && instrument.status !== "active")
      )
        throw new AppError(
          "INVALID_INPUT",
          "This listing is currently research-only."
        )
      const market = await observation(
        instrument.exchange,
        existing.instrument_key,
        true
      )
      const { data, error } = await db.rpc("convert_paper_order_to_market", {
        ...args,
        ...market.fields,
      })
      if (error) orderError(error.message)
      return response(data, started)
    }
    if (body.action === "modify") {
      const parsed = modifySchema.safeParse(body)
      if (!parsed.success)
        throw new AppError(
          "INVALID_INPUT",
          "Enter a valid quantity and limit price."
        )
      const edit = parsed.data
      const { data: existing, error: lookupError } = await db
        .from("paper_orders")
        .select("instrument_key")
        .eq("user_id", user.id)
        .eq("id", edit.id)
        .maybeSingle()
      if (lookupError)
        throw new AppError(
          "DATABASE_ERROR",
          "Could not check your order. Retry with the same request.",
          503
        )
      if (!existing) orderError("order not found")
      const { data: budget } = await db.rpc("consume_request_budget", {
        p_bucket: `order:${user.id}`,
        p_limit: 20,
      })
      if (!budget)
        throw new AppError(
          "RATE_LIMIT",
          "Too many order changes. Please wait a minute.",
          429
        )
      const instrument = await resolveInstrument(existing.instrument_key)
      const market = instrument
        ? await observation(
            instrument.exchange,
            instrument.key ?? existing.instrument_key,
            false
          )
        : {
            fields: {
              p_price_paise: null,
              p_quote_at: null,
              p_received_at: null,
              p_session_at: null,
            },
            queueReason: "waiting_for_data",
          }
      const { data, error } = await db.rpc("modify_paper_order", {
        p_user: user.id,
        p_id: edit.id,
        p_request_id: edit.requestId,
        p_expected_version: edit.expectedVersion,
        p_quantity: edit.quantity,
        p_limit_price_paise: edit.limitPricePaise,
        ...market.fields,
      })
      if (error) orderError(error.message)
      return response({ ...data, queueReason: market.queueReason }, started)
    }
    if (body.action !== "trade")
      throw new AppError("INVALID_INPUT", "Unknown account action.")
    const parsed = orderSchema.safeParse(body)
    if (!parsed.success)
      throw new AppError(
        "INVALID_INPUT",
        "Enter a supported stock, order type, price, and positive whole-share quantity."
      )
    const order = parsed.data
    const args = {
      p_user: user.id,
      p_id: order.id,
      p_key: order.key,
      p_side: order.side,
      p_quantity: order.quantity,
      p_order_type: order.orderType,
      p_limit_price_paise: order.limitPricePaise ?? null,
    }
    const { data: existing, error: lookupError } = await db
      .from("paper_orders")
      .select(
        "id,instrument_key,side,quantity,order_type,limit_price_paise,submitted_quantity,submitted_limit_price_paise,submitted_order_type"
      )
      .eq("user_id", user.id)
      .eq("id", order.id)
      .maybeSingle()
    if (lookupError)
      throw new AppError(
        "DATABASE_ERROR",
        "Could not check the order. Please retry with the same order ID.",
        503
      )
    if (existing) {
      if (
        existing.instrument_key !== order.key ||
        existing.side !== order.side ||
        (existing.submitted_quantity ?? existing.quantity) !== order.quantity ||
        (existing.submitted_order_type ?? existing.order_type) !==
          order.orderType ||
        (existing.submitted_limit_price_paise ?? existing.limit_price_paise) !==
          (order.limitPricePaise ?? null)
      )
        orderError("idempotency conflict")
      const { data, error } = await db.rpc("submit_paper_order", {
        ...args,
        p_price_paise: null,
        p_quote_at: null,
        p_received_at: null,
        p_session_at: null,
      })
      if (error) orderError(error.message)
      return response({ ...data, duplicate: true }, started)
    }
    const instrument = await resolveInstrument(order.key)
    if (
      !instrument ||
      instrument.kind === "index" ||
      instrument.kind === "reit" ||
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
    const marketStarted = performance.now()
    const market = await observation(
      instrument.exchange,
      order.key,
      order.orderType === "market"
    )
    const marketTime = performance.now() - marketStarted
    const databaseStarted = performance.now()
    const { data, error } = await db.rpc("submit_paper_order", {
      ...args,
      ...market.fields,
    })
    if (error) orderError(error.message)
    return response({ ...data, queueReason: market.queueReason }, started, [
      `auth;dur=${authTime.toFixed(1)}`,
      `market;dur=${marketTime.toFixed(1)}`,
      `database;dur=${(performance.now() - databaseStarted).toFixed(1)}`,
    ])
  } catch (error) {
    if (error instanceof SyntaxError)
      return failure(new AppError("INVALID_INPUT", "Invalid request body."))
    return failure(error)
  }
}
