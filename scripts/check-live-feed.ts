import protobuf from "protobufjs"
import { WebSocket } from "ws"
import { provider } from "../lib/stox/data-provider"
import { normalizeFeed, feedCandles } from "../lib/stox/feed-normalizer"
// Read-only provider smoke check. Never prints tokens or the authorized socket URL.
const root = await protobuf.load("services/live-feed/MarketDataFeedV3.proto"),
  type = root.lookupType(
    "com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse"
  )
const authorization = await provider("/v3/feed/market-data-feed/authorize")
const url = authorization.data?.authorized_redirect_uri
if (typeof url !== "string" || !url.startsWith("wss://"))
  throw new Error("Provider did not authorize a secure feed")
const socket = new WebSocket(url, { handshakeTimeout: 15000 }),
  key = "NSE_INDEX|Nifty 50"
let messages = 0,
  verified = 0,
  candles = 0,
  marketStatus = "UNKNOWN",
  latestProviderTime: string | null = null
const delays: number[] = []
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => {
    socket.close()
    resolve()
  }, 15000)
  socket.on("open", () =>
    socket.send(
      Buffer.from(
        JSON.stringify({
          guid: "stox-readonly-check",
          method: "sub",
          data: { mode: "full", instrumentKeys: [key] },
        })
      )
    )
  )
  socket.on("message", (bytes) => {
    const message = type.toObject(type.decode(Buffer.from(bytes as Buffer)), {
      longs: String,
      enums: String,
    })
    messages++
    marketStatus = message.marketInfo?.segmentStatus?.NSE_INDEX ?? marketStatus
    const receivedAt = new Date().toISOString()
    if (message.currentTs) {
      latestProviderTime = new Date(Number(message.currentTs)).toISOString()
      delays.push(Date.now() - Number(message.currentTs))
    }
    if (message.feeds?.[key]) {
      if (normalizeFeed(key, message.feeds[key], receivedAt)) verified++
      candles += feedCandles(message.feeds[key]).length
    }
  })
  socket.on("error", () => {
    clearTimeout(timer)
    reject(new Error("Provider feed connection failed"))
  })
  socket.on("close", () => {
    clearTimeout(timer)
    resolve()
  })
})
console.log(
  JSON.stringify({
    messages,
    verifiedQuoteMessages: verified,
    minuteCandles: candles,
    marketStatus,
    latestProviderTime,
    medianProviderToReceiveMs: delays.length
      ? delays.sort((a, b) => a - b)[Math.floor(delays.length / 2)]
      : null,
  })
)
if (!verified) process.exitCode = 1
