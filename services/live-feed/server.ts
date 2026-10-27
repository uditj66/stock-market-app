import { createServer } from "node:http"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"
import { WebSocketServer, WebSocket } from "ws"
import protobuf from "protobufjs"
import { database, provider, AppError } from "../../lib/stox/data-provider"
import {
  normalizeFeed,
  feedCandles,
  type RawFeed,
} from "../../lib/stox/feed-normalizer"
import { rankLive, type LiveMessage } from "../../lib/stox/live"
import type { Quote } from "../../lib/stox/domain"
import type {
  Instrument,
  PageResult,
  ScreenRow,
} from "../../lib/stox/catalogue"
import { isUniverse } from "../../lib/stox/universes"
import { canStreamUniverse, feedState } from "../../lib/stox/live-policy"
import { MARKET, fullFeedLimit } from "../../lib/stox/market-config"
import {
  validFeedRequest,
  type FeedRequest,
} from "../../lib/stox/live-protocol"
import { z } from "zod"
import { OrderMatcher } from "./order-matcher"
import { SnapshotRefresh } from "./snapshot-refresh"
import { main as refreshMarket } from "../../scripts/market-sync"
const requestSchema = z
  .object({
    keys: z.array(z.string()).max(MARKET.visibleLimit),
    universe: z.string().optional(),
    sort: z.enum(["gainers", "losers", "volume"]).default("gainers"),
  })
  .refine(validFeedRequest)

if (!process.env.LIVE_FEED_OWNER_ID || !process.env.LIVE_FEED_ALLOWED_ORIGIN)
  throw new Error(
    "Configure owner and allowed origin before starting personal feed"
  )
const db = database(),
  limit = fullFeedLimit(process.env.LIVE_FEED_FULL_LIMIT)
const root = await protobuf.load(
  fileURLToPath(new URL("./MarketDataFeedV3.proto", import.meta.url))
)
const Feed = root.lookupType(
  "com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse"
)
type Client = {
  keys: string[]
  members: Instrument[]
  total: number
  sort: string
  eligible: boolean
  expires: number
  expected: number
  lastSent: string
  revision: number
  rankingRevision: number
  ranked?: Instrument[]
  universe?: string
  configuredAt: number
  heartbeatAt: number
}
const clients = new Map<WebSocket, Client>(),
  quotes: Record<string, Quote> = {}
let upstream: WebSocket | undefined,
  retry = 0,
  connecting = false,
  subscribed = new Set<string>(),
  segments: Record<string, string> = {},
  lastMessage = 0,
  providerTime = 0,
  providerAuthentication = false,
  retryTimer: ReturnType<typeof setTimeout> | undefined,
  socketEpoch = 0,
  lastMarketMessage = 0,
  revision = 0,
  rankingRevision = 0,
  lastPing = 0,
  shuttingDown = false
const membershipCache = new Map<
  string,
  { at: number; members: Instrument[]; total: number; expected: number }
>()
const updates = new WeakMap<WebSocket, number>()
const metrics = {
  upstreamConnections: 0,
  outgoingMessages: 0,
  rankingCalculations: 0,
}
const matcher = new OrderMatcher(db, () => sync())
const snapshotRefresh = new SnapshotRefresh({
  active: () => !shuttingDown && clients.size > 0,
  latest: async () => {
    const { data, error } = await db
      .from("market_snapshots")
      .select("completed_at")
      .eq("published", true)
      .order("completed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw new Error("SNAPSHOT_LOOKUP_FAILED")
    return data?.completed_at ?? null
  },
  refresh: () => refreshMarket("snapshot"),
})
const snapshotTimer = setInterval(() => void snapshotRefresh.tick(), 10000)
let quoteWrites: Record<string, Quote> = {},
  publishingQuotes = false,
  publishingHealth = false,
  healthWrittenAt = 0
const server = createServer((req, res) => {
  res.writeHead(req.url === "/health" ? 200 : 404, {
    "Content-Type": "application/json",
  })
  res.end(
    JSON.stringify({
      service: "stox-live-feed",
      connected: upstream?.readyState === WebSocket.OPEN,
      lastMessage,
      protocol: 2,
      lastMarketMessage,
      providerTime,
      providerAuthentication,
      subscribers: clients.size,
      metrics,
      execution: matcher.health,
      snapshotRefresh: snapshotRefresh.health,
    })
  )
})
const wss = new WebSocketServer({
  server,
  maxPayload: 32768,
  verifyClient: ({ origin }: { origin: string }) =>
    origin === process.env.LIVE_FEED_ALLOWED_ORIGIN,
})
function send(ws: WebSocket, message: LiveMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    if (ws.bufferedAmount > 1024 * 1024) ws.close(1013)
    else {
      ws.send(JSON.stringify(message))
      metrics.outgoingMessages++
    }
  }
}
function state(c: Client): LiveMessage["state"] {
  if (providerAuthentication) return "Provider authentication required"
  const keys = c.members.length ? c.members.map((i) => i.key) : c.keys
  return feedState({
    connected: upstream?.readyState === WebSocket.OPEN,
    heartbeatAt: lastMessage,
    now: Date.now(),
    eligible: c.eligible,
    keys,
    segments,
    quotes,
    marketMessageAt: lastMarketMessage,
  })
}
function desired() {
  return new Set(
    [
      ...new Set([
        ...matcher.keys,
        ...[...clients.values()].flatMap((c) => [
          ...c.keys,
          ...(c.eligible ? c.members.map((i) => i.key) : []),
        ]),
      ]),
    ].slice(0, limit)
  )
}
function sync() {
  if (!clients.size && !matcher.keys.length) {
    clearTimeout(retryTimer)
    retryTimer = undefined
    socketEpoch++
    connecting = false
    upstream?.close()
    upstream = undefined
    subscribed.clear()
    for (const key of Object.keys(quotes)) delete quotes[key]
    return
  }
  if (upstream?.readyState !== WebSocket.OPEN) {
    void connect()
    return
  }
  const wanted = desired()
  for (const [method, keys] of [
    ["unsub", [...subscribed].filter((k) => !wanted.has(k))],
    ["sub", [...wanted].filter((k) => !subscribed.has(k))],
  ] as const) {
    for (let i = 0; i < keys.length; i += 100)
      upstream.send(
        Buffer.from(
          JSON.stringify({
            guid: randomUUID(),
            method,
            data: { mode: "full", instrumentKeys: keys.slice(i, i + 100) },
          })
        )
      )
  }
  for (const k of subscribed) if (!wanted.has(k)) delete quotes[k]
  subscribed = wanted
}
async function connect() {
  if (
    shuttingDown ||
    providerAuthentication ||
    retryTimer ||
    connecting ||
    (!clients.size && !matcher.keys.length) ||
    upstream?.readyState === WebSocket.OPEN ||
    upstream?.readyState === WebSocket.CONNECTING
  )
    return
  connecting = true
  const epoch = ++socketEpoch
  try {
    const auth = await provider("/v3/feed/market-data-feed/authorize")
    if (epoch !== socketEpoch || shuttingDown) return
    providerAuthentication = false
    if (!clients.size && !matcher.keys.length) {
      connecting = false
      return
    }
    const url = auth.data?.authorized_redirect_uri
    if (typeof url !== "string" || !url.startsWith("wss://"))
      throw new Error("Feed authorization failed")
    const socket = new WebSocket(url, { handshakeTimeout: 15000 })
    upstream = socket
    socket.on("open", () => {
      if (epoch !== socketEpoch) {
        socket.close()
        return
      }
      retry = 0
      metrics.upstreamConnections++
      connecting = false
      subscribed.clear()
      segments = {}
      lastMessage = Date.now()
      sync()
    })
    socket.on("pong", () => {
      if (epoch !== socketEpoch) return
      lastMessage = Date.now()
    })
    socket.on("ping", () => {
      if (epoch !== socketEpoch) return
      lastMessage = Date.now()
    })
    socket.on("message", (bytes) => {
      if (epoch !== socketEpoch) return
      try {
        const message = Feed.toObject(
          Feed.decode(Buffer.from(bytes as Buffer)),
          { longs: String, enums: String }
        ) as {
          feeds?: Record<string, RawFeed>
          currentTs?: string
          marketInfo?: { segmentStatus?: Record<string, string> }
        }
        lastMessage = Date.now()
        lastMarketMessage = lastMessage
        if (Number.isFinite(Number(message.currentTs)))
          providerTime = Number(message.currentTs)
        if (message.marketInfo?.segmentStatus)
          segments = message.marketInfo.segmentStatus
        const changed: Record<string, Quote> = {}
        for (const [key, raw] of Object.entries(message.feeds ?? {})) {
          if (!subscribed.has(key)) continue
          const q = normalizeFeed(key, raw, new Date().toISOString())
          if (q && (!quotes[key] || q.asOf >= quotes[key].asOf)) {
            if (JSON.stringify(quotes[key]) === JSON.stringify(q)) continue
            if (
              !quotes[key] ||
              quotes[key].changePct !== q.changePct ||
              quotes[key].volume !== q.volume
            )
              rankingRevision++
            quotes[key] = q
            changed[key] = q
            quoteWrites[key] = q
          }
        }
        if (Object.keys(changed).length || message.marketInfo) revision++
        void matcher.observe(changed)
        for (const [ws, c] of clients) {
          const visible = [
            ...new Set([...c.keys, ...(c.ranked?.map((i) => i.key) ?? [])]),
          ]
          const own = Object.fromEntries(
            visible.filter((k) => changed[k]).map((k) => [k, changed[k]])
          )
          if (Object.keys(own).length)
            send(ws, {
              state: state(c),
              priceState: priceState(c),
              quotes: own,
              candles: Object.fromEntries(
                c.keys
                  .filter((k) => message.feeds?.[k])
                  .map((k) => [k, feedCandles(message.feeds![k])])
              ),
            })
        }
      } catch {
        upstream?.close(1002)
      }
    })
    socket.on("error", () => socket.terminate())
    socket.on("close", () => {
      if (epoch !== socketEpoch) return
      upstream = undefined
      connecting = false
      subscribed.clear()
      for (const k of Object.keys(quotes)) delete quotes[k]
      for (const [ws] of clients) send(ws, { state: "Reconnecting" })
      scheduleReconnect()
    })
  } catch (error) {
    if (epoch !== socketEpoch) return
    providerAuthentication =
      (error instanceof AppError &&
        ["TOKEN_MISSING", "TOKEN_EXPIRED", "PROVIDER_AUTH"].includes(
          error.code
        )) ||
      (error instanceof Error &&
        /token is invalid or expired/.test(error.message))
    connecting = false
    scheduleReconnect()
  }
}
function scheduleReconnect() {
  if (
    shuttingDown ||
    (!clients.size && !matcher.keys.length) ||
    providerAuthentication ||
    retryTimer
  )
    return
  retryTimer = setTimeout(
    () => {
      retryTimer = undefined
      void connect()
    },
    Math.min(MARKET.retryMaxMs, 1000 * 2 ** retry++)
  )
}
function priceState(c: Client) {
  if (providerAuthentication) return "Provider authentication required" as const
  return feedState({
    connected: upstream?.readyState === WebSocket.OPEN,
    heartbeatAt: lastMessage,
    now: Date.now(),
    eligible: true,
    keys: c.keys,
    segments,
    quotes,
    marketMessageAt: lastMarketMessage,
  })
}
async function configure(ws: WebSocket, p: FeedRequest, expires: number) {
  const update = (updates.get(ws) ?? 0) + 1
  updates.set(ws, update)
  const cached = p.universe ? membershipCache.get(p.universe) : undefined
  let members: Instrument[] = [],
    total = 0,
    expected = 0
  if (cached && Date.now() - cached.at < MARKET.membershipTtlMs)
    ({ members, total, expected } = cached)
  else if (p.universe) {
    if (p.universe !== "all") {
      const source = await db
        .from("market_universe_sources")
        .select("member_count")
        .eq("universe", p.universe)
        .single()
      if (source.error) throw new Error("Membership unavailable")
      expected = source.data.member_count
    }
    for (let page = 1; page <= Math.ceil(limit / 50) + 1; page++) {
      const result = await db.rpc("screen_market", {
        p_filters: { universe: p.universe, companies: "true", sort: "name" },
        p_page: page,
        p_size: 50,
      })
      if (result.error) throw new Error("Catalogue unavailable")
      const batch = result.data as PageResult<ScreenRow>
      total = batch.total
      if (total > limit) break
      members.push(...batch.data)
      if (members.length >= total) break
    }
    membershipCache.set(p.universe, {
      members,
      total,
      expected,
      at: Date.now(),
    })
  }
  const keys = [...new Set(p.keys)]
  if (keys.length) {
    const listed = await db
      .from("market_instruments")
      .select("instrument_key")
      .in("instrument_key", keys)
    if (listed.error || listed.data?.length !== keys.length)
      throw new Error("Invalid instrument")
  }
  if (ws.readyState !== WebSocket.OPEN || updates.get(ws) !== update) return
  const occupied = new Set([
    ...matcher.keys,
    ...[...clients]
      .filter(([socket]) => socket !== ws)
      .flatMap(([, c]) => [
        ...c.keys,
        ...(c.eligible ? c.members.map((i) => i.key) : []),
      ]),
  ])
  if (new Set([...occupied, ...keys]).size > limit) {
    const previous = clients.get(ws)
    if (previous) {
      previous.eligible = false
      previous.members = []
      previous.ranked = undefined
      previous.total = total
      previous.revision = -1
      sync()
    }
    send(ws, {
      state: "Snapshot",
      code: "CAPACITY",
      reason: "Subscription capacity reached",
    })
    return
  }
  const eligible =
    !p.universe ||
    canStreamUniverse(
      total,
      members.length,
      expected,
      [...occupied],
      keys,
      members.map((i) => i.key),
      limit
    )
  clients.set(ws, {
    keys,
    members,
    total,
    expected,
    sort: p.sort ?? "gainers",
    eligible,
    expires,
    lastSent: "",
    revision: -1,
    rankingRevision: -1,
    universe: p.universe,
    configuredAt: Date.now(),
    heartbeatAt: Date.now(),
  })
  revision++
  rankingRevision++
  sync()
  send(ws, {
    state: eligible ? "Connecting" : "Snapshot",
    total,
    covered: 0,
    quotes: Object.fromEntries(
      keys.filter((key) => quotes[key]).map((key) => [key, quotes[key]])
    ),
    code: eligible ? undefined : "CAPACITY",
    reason: eligible
      ? undefined
      : "Complete live coverage unavailable; using snapshot rankings",
  })
}
wss.on("connection", (ws) => {
  const timeout = setTimeout(() => ws.close(1008), 10000)
  let authenticating = false
  let authorized = false
  ws.on("message", async (bytes) => {
    if (clients.has(ws)) {
      try {
        const current = clients.get(ws)!,
          message = JSON.parse(bytes.toString())
        if (current.expires <= Date.now()) {
          send(ws, { state: "Authentication required", code: "USER_AUTH" })
          ws.close(1008)
          return
        }
        if (message.type === "ping") return
        if (message.type === "update") {
          await configure(ws, requestSchema.parse(message), current.expires)
          return
        }
      } catch {
        const previous = clients.get(ws)
        if (previous) {
          previous.eligible = false
          previous.members = []
          previous.ranked = undefined
          previous.revision = -1
          sync()
        }
        send(ws, {
          state: "Snapshot",
          code: "INVALID_INPUT",
          reason: "Could not update feed subscription",
        })
        return
      }
      ws.close(1008)
      return
    }
    if (authenticating || clients.has(ws)) {
      ws.close(1008)
      return
    }
    authenticating = true
    try {
      const p = JSON.parse(bytes.toString())
      if (
        typeof p.token !== "string" ||
        !Array.isArray(p.keys) ||
        p.keys.length > 200 ||
        p.keys.some((k: unknown) => typeof k !== "string" || k.length > 150) ||
        (p.universe && !isUniverse(p.universe)) ||
        !["gainers", "losers", "volume"].includes(p.sort ?? "gainers")
      )
        throw new Error("Invalid request")
      const { data, error } = await db.auth.getUser(p.token)
      if (error || data.user?.id !== process.env.LIVE_FEED_OWNER_ID)
        throw new Error("Unauthorized")
      const claims = JSON.parse(
        Buffer.from(p.token.split(".")[1], "base64url").toString()
      )
      if (
        !Number.isFinite(Number(claims.exp)) ||
        Number(claims.exp) * 1000 <= Date.now()
      )
        throw new Error("Expired session")
      authorized = true
      await configure(ws, requestSchema.parse(p), Number(claims.exp) * 1000)
      clearTimeout(timeout)
    } catch {
      send(ws, {
        state: authorized ? "Snapshot" : "Authentication required",
        reason: authorized
          ? "Membership is unavailable; using snapshot rankings"
          : "Sign in as the configured owner",
      })
      ws.close(authorized ? 1013 : 1008)
    }
  })
  ws.on("close", () => {
    clearTimeout(timeout)
    clients.delete(ws)
    sync()
  })
})
async function publishQuotes() {
  if (publishingQuotes || !Object.keys(quoteWrites).length) return
  publishingQuotes = true
  const batch = quoteWrites
  quoteWrites = {}
  try {
    const { error } = await db.rpc("publish_live_quotes", { p_quotes: batch })
    if (error) {
      // A later observation always wins over a retried write.
      quoteWrites = { ...batch, ...quoteWrites }
    }
  } finally {
    publishingQuotes = false
  }
}
async function publishExecutionHealth() {
  if (publishingHealth || Date.now() - healthWrittenAt < 5000) return
  publishingHealth = true
  try {
    const { error } = await db
      .from("market_cache")
      .upsert({
        cache_key: "paper-execution:v1",
        payload: matcher.health,
        updated_at: new Date().toISOString(),
      })
    if (!error) healthWrittenAt = Date.now()
  } finally {
    publishingHealth = false
  }
}
const orderTimer = setInterval(() => {
  void matcher.poll(quotes)
  void publishQuotes().catch(() => {
    /* Retry fresh observations next cycle. */
  })
  void publishExecutionHealth().catch(() => {
    /* Stale health fails visibly in the UI. */
  })
}, 1000)
void matcher.poll(quotes)
const tickTimer = setInterval(() => {
  if (upstream?.readyState === WebSocket.OPEN) {
    const active =
      Object.values(segments).some((status) => status === "NORMAL_OPEN") &&
      subscribed.size > 0
    if (
      Date.now() - lastMessage > MARKET.staleConnectionMs ||
      (active &&
        lastMarketMessage > 0 &&
        Date.now() - lastMarketMessage > MARKET.staleConnectionMs)
    )
      upstream.terminate()
    else if (Date.now() - lastPing >= MARKET.heartbeatMs) {
      lastPing = Date.now()
      upstream.ping()
    }
  }
  for (const [ws, c] of clients) {
    if (c.universe && Date.now() - c.configuredAt >= MARKET.membershipTtlMs) {
      c.configuredAt = Date.now()
      void configure(
        ws,
        { keys: c.keys, universe: c.universe, sort: c.sort },
        c.expires
      ).catch(() => {
        c.eligible = false
        c.revision = -1
      })
    }
    if (c.expires <= Date.now()) {
      send(ws, { state: "Authentication required" })
      ws.close(1008)
      continue
    }
    const metadata = {
      state: state(c),
      priceState: priceState(c),
      total: c.total,
      covered: c.members.filter((i) => quotes[i.key]?.verifiedTime).length,
      code: providerAuthentication ? ("PROVIDER_AUTH" as const) : undefined,
      reason: providerAuthentication
        ? "Update the Upstox token in the feed service and restart it."
        : undefined,
    }
    const signature = JSON.stringify(metadata)
    if (
      c.lastSent === signature &&
      (c.revision === revision ||
        !c.members.length ||
        c.rankingRevision === rankingRevision)
    ) {
      if (Date.now() - c.heartbeatAt >= MARKET.heartbeatMs) {
        send(ws, { ...metadata, heartbeatAt: new Date().toISOString() })
        c.heartbeatAt = Date.now()
      }
      continue
    }
    const recalculate =
      metadata.state === "Live" &&
      c.members.length > 0 &&
      (c.rankingRevision !== rankingRevision || !c.ranked)
    if (recalculate) {
      c.ranked = rankLive(c.members, quotes, c.sort).slice(0, 20)
      c.rankingRevision = rankingRevision
      metrics.rankingCalculations++
    }
    const ranked = metadata.state === "Live" ? c.ranked : undefined
    const keys = recalculate ? (ranked?.map((i) => i.key) ?? []) : []
    send(ws, {
      ...metadata,
      rankings: recalculate || c.lastSent !== signature ? ranked : undefined,
      quotes: keys.length
        ? Object.fromEntries(
            keys.filter((k) => quotes[k]).map((k) => [k, quotes[k]])
          )
        : undefined,
      total: c.total,
      covered: c.members.filter((i) => quotes[i.key]?.verifiedTime).length,
      asOf: providerTime ? new Date(providerTime).toISOString() : undefined,
      sessions: Object.fromEntries(
        Object.entries(segments)
          .filter(([key]) => key === "NSE_EQ" || key === "BSE_EQ")
          .map(([key, status]) => [
            key.slice(0, 3),
            { status, asOf: new Date(lastMarketMessage).toISOString() },
          ])
      ),
    })
    c.lastSent = signature
    c.revision = revision
    c.heartbeatAt = Date.now()
  }
}, 1000)
server.listen(Number(process.env.PORT ?? 8080), "0.0.0.0", () => {
  const address = server.address()
  if (address && typeof address !== "string")
    console.log(
      JSON.stringify({ event: "live_feed_started", port: address.port })
    )
})
process.on("SIGTERM", () => {
  shuttingDown = true
  matcher.stop()
  clearInterval(orderTimer)
  clearInterval(snapshotTimer)
  socketEpoch++
  clearTimeout(retryTimer)
  clearInterval(tickTimer)
  for (const ws of clients.keys()) ws.close(1001)
  upstream?.close()
  wss.close()
  server.close(() => process.exit(0))
})
