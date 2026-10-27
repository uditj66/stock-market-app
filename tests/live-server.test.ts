import { spawn, type ChildProcess } from "node:child_process"
import { beforeAll, afterAll, it, expect } from "vitest"
import { WebSocket } from "ws"
import { createServer, type Server } from "node:http"
let child: ChildProcess, port: number
let backend: Server, backendPort: number
beforeAll(async () => {
  backend = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json")
    res.end(
      JSON.stringify(
        req.url?.startsWith("/auth/v1/user")
          ? { id: "fixture-owner", aud: "authenticated", role: "authenticated" }
          : []
      )
    )
  })
  await new Promise<void>((resolve) => backend.listen(0, "127.0.0.1", resolve))
  backendPort = (backend.address() as { port: number }).port
  child = spawn(
    process.execPath,
    ["--import", "tsx", "services/live-feed/server.ts"],
    {
      env: {
        ...process.env,
        PORT: "0",
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${backendPort}`,
        SUPABASE_SERVICE_ROLE_KEY: "fixture-server-key",
        LIVE_FEED_OWNER_ID: "fixture-owner",
        LIVE_FEED_ALLOWED_ORIGIN: "https://stox.example",
        UPSTOX_ACCESS_TOKEN: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  )
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Feed service failed to start")),
      12000
    )
    child.once("exit", (code) => {
      clearTimeout(timeout)
      reject(new Error(`Feed service exited (${code})`))
    })
    child.stdout!.on("data", (bytes) => {
      for (const line of bytes.toString().trim().split("\n")) {
        try {
          const message = JSON.parse(line)
          if (message.event === "live_feed_started") {
            port = message.port
            clearTimeout(timeout)
            resolve()
          }
        } catch {
          /* Ignore unrelated startup output. */
        }
      }
    })
  })
}, 15000)
afterAll(() => {
  child?.kill()
  backend?.close()
})
it("boots with no upstream or subscribers and exposes only nonsensitive health", async () => {
  const r = await fetch(`http://127.0.0.1:${port}/health`)
  expect(r.status).toBe(200)
  expect(await r.json()).toMatchObject({
    service: "stox-live-feed",
    connected: false,
    lastMessage: 0,
    snapshotRefresh: {
      running: false,
      checkedAt: null,
      snapshotAt: null,
      error: null,
    },
  })
})
it("rejects foreign origins before any authentication or subscription", async () => {
  const status = await new Promise<number>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
      origin: "https://other.example",
    })
    ws.on("unexpected-response", (_req, res) => {
      res.resume()
      resolve(res.statusCode!)
      ws.terminate()
    })
    ws.on("error", () => {})
    ws.on("open", () => {
      ws.close()
      reject(new Error("Foreign origin accepted"))
    })
  })
  expect(status).toBe(401)
})
it("requires credentials before accepting keys and does not leak provider data", async () => {
  const result = await new Promise<{ state: string; code: number }>(
    (resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        origin: "https://stox.example",
      })
      let state = ""
      ws.on("open", () => ws.send(JSON.stringify({ keys: [] })))
      ws.on("message", (bytes) => {
        state = JSON.parse(bytes.toString()).state
      })
      ws.on("close", (code) => resolve({ state, code }))
      ws.on("error", reject)
    }
  )
  expect(result).toEqual({ state: "Authentication required", code: 1008 })
})
it("updates an authenticated subscription without reconnecting and halts provider-auth retries", async () => {
  const token = [
    Buffer.from('{"alg":"HS256"}').toString("base64url"),
    Buffer.from(
      JSON.stringify({
        sub: "fixture-owner",
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString("base64url"),
    "signature",
  ].join(".")
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
    origin: "https://stox.example",
  })
  const states: string[] = []
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("No subscription response")),
      5000
    )
    ws.on("open", () => ws.send(JSON.stringify({ token, keys: [] })))
    ws.on("message", (bytes) => {
      const message = JSON.parse(bytes.toString())
      states.push(message.state)
      if (message.code === "PROVIDER_AUTH") {
        clearTimeout(timeout)
        resolve()
      }
    })
    ws.on("error", reject)
  })
  ws.send(JSON.stringify({ type: "update", keys: [] }))
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(ws.readyState).toBe(WebSocket.OPEN)
  expect(states).toContain("Provider authentication required")
  const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json()
  expect(health.providerAuthentication).toBe(true)
  expect(health.metrics.upstreamConnections).toBe(0)
  ws.close()
})
