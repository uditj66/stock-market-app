import { z } from "zod"
import { authenticated, AppError, failure } from "@/lib/stox/server"

const id = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine(
    (value) =>
      /^[1-9]\d{0,18}$/.test(value) &&
      BigInt(value) <= BigInt("9223372036854775807")
  )
const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  before: id.optional(),
  unread: z.enum(["true", "false"]).default("false"),
})
const readSchema = z.union([
  z.object({ action: z.literal("read"), id }),
  z.object({ action: z.literal("readAll"), throughId: id }),
])
function json(data: unknown) {
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  })
}
export async function GET(request: Request) {
  try {
    const { db, user } = await authenticated(request)
    const query = querySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams)
    )
    if (!query.success)
      throw new AppError("INVALID_INPUT", "Invalid notification page.")
    const { data, error } = await db.rpc("list_order_notifications", {
      p_user: user.id,
      p_limit: query.data.limit,
      p_before: query.data.before ?? null,
      p_unread: query.data.unread === "true",
    })
    if (error)
      throw new AppError(
        "DATABASE_ERROR",
        "Could not load notifications. Please retry.",
        503
      )
    return json(data)
  } catch (error) {
    return failure(error)
  }
}
export async function POST(request: Request) {
  try {
    const { db, user } = await authenticated(request)
    const parsed = readSchema.safeParse(await request.json())
    if (!parsed.success)
      throw new AppError("INVALID_INPUT", "Choose a notification to mark read.")
    const { data, error } = await db.rpc("mark_order_notifications_read", {
      p_user: user.id,
      p_id: parsed.data.action === "read" ? parsed.data.id : null,
      p_through:
        parsed.data.action === "readAll" ? parsed.data.throughId : null,
    })
    if (error)
      throw new AppError(
        "DATABASE_ERROR",
        "Could not update notification read status. Please retry.",
        503
      )
    return json(data)
  } catch (error) {
    return failure(
      error instanceof SyntaxError
        ? new AppError("INVALID_INPUT", "Invalid notification request.")
        : error
    )
  }
}
