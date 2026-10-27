import { collectRankings, type CollectorDependencies } from "./worker.ts"
declare const Deno: {
  env: { get: (key: string) => string | undefined }
  serve: (handler: (request: Request) => Promise<Response>) => void
}

// Authenticate inside the function; the scheduled secret is independent of JWT expiry.
Deno.serve(async (request: Request) => {
  const supplied = request.headers.get("x-ranking-secret")
  if (request.method !== "POST" || !supplied)
    return new Response("Unauthorized", { status: 401 })
  const url = Deno.env.get("SUPABASE_URL")!
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  const rpc: CollectorDependencies["rpc"] = async (name, args = {}) => {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      const code =
        typeof error.code === "string" && /^[A-Z0-9]{5}$/.test(error.code)
          ? error.code
          : "ERROR"
      throw new Error(
        `DATABASE_${response.status}_${code}_${name.toUpperCase()}`
      )
    }
    const body = await response.text()
    return body ? JSON.parse(body) : null
  }
  try {
    const config = await rpc("ranking_worker_config")
    const hash = (value: string) =>
      crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
    const [a, b] = await Promise.all([
      hash(supplied),
      hash(config.secret ?? ""),
    ])
    let difference = 0
    const left = new Uint8Array(a),
      right = new Uint8Array(b)
    for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i]
    if (!config.secret || difference)
      return new Response("Unauthorized", { status: 401 })
    const body = await request.json().catch(() => ({}))
    if (!config.enabled && body.validate !== true)
      return Response.json({ status: "disabled" })
    const result = await collectRankings(
      { rpc, fetch, now: Date.now, uuid: () => crypto.randomUUID() },
      config
    )
    console.log(JSON.stringify(result))
    return Response.json(result, {
      status: result.status === "failed" ? 503 : 200,
    })
  } catch {
    // Never return provider payloads, tokens, or PostgREST diagnostics.
    return Response.json(
      { status: "failed", code: "COLLECTOR_UNAVAILABLE" },
      { status: 503 }
    )
  }
})
