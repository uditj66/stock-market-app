import "server-only"
import { AppError, database } from "./data-provider"
export { AppError, database, provider } from "./data-provider"
export async function authenticated(request: Request) {
  const bearer = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/)?.[1]
  if (!bearer)
    throw new AppError("UNAUTHORIZED", "Sign in to access your account.", 401)
  const db = database()
  const { data, error } = await db.auth.getUser(bearer)
  if (error || !data.user)
    throw new AppError(
      "UNAUTHORIZED",
      "Your session has expired. Please sign in again.",
      401
    )
  return { db, user: data.user }
}

export function failure(error: unknown) {
  const known = error instanceof AppError
  if (!known)
    console.error(
      JSON.stringify({ event: "request_failed", at: new Date().toISOString() })
    )
  return Response.json(
    {
      ...(known && error.rateLimit?.retryAfterMs
        ? { retryAfterMs: error.rateLimit.retryAfterMs }
        : {}),
      error: {
        code: known ? error.code : "INTERNAL",
        message: known
          ? error.message
          : "This request could not be completed. Please retry.",
      },
    },
    { status: known ? error.status : 500 }
  )
}
