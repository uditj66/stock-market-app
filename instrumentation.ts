import type { Instrumentation } from "next"

// Vercel captures this structured event. Never log request headers, bodies,
// provider response bodies, or raw errors that might contain credentials.
export const onRequestError: Instrumentation.onRequestError = async (
  _error,
  _request,
  context
) => {
  console.error(
    JSON.stringify({
      event: "unhandled_request_error",
      route: context.routePath,
      router: context.routerKind,
      at: new Date().toISOString(),
    })
  )
}
