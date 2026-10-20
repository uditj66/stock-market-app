import type { LiveMessage } from "./live"
import { mergeQuotes } from "./quote-state"
import { MARKET } from "./market-config"
import { normalizeCandles } from "./candles"
import type { FeedRequest } from "./live-protocol"
export { validFeedRequest } from "./live-protocol"
type Socket = Pick<
  WebSocket,
  | "readyState"
  | "send"
  | "close"
  | "onopen"
  | "onmessage"
  | "onclose"
  | "onerror"
>
export const EMPTY_FEED: LiveMessage = { state: "Snapshot", epoch: 0 }
const states = new Set([
  "Snapshot",
  "Connecting",
  "Reconnecting",
  "Live",
  "Market closed",
  "Authentication required",
  "Provider authentication required",
])
export class LiveClient {
  private requests = new Map<string, FeedRequest>()
  private listeners = new Set<() => void>()
  private socket?: Socket
  private retryTimer?: ReturnType<typeof setTimeout>
  private heartbeatTimer?: ReturnType<typeof setInterval>
  private handshakeTimer?: ReturnType<typeof setTimeout>
  private stopTimer?: ReturnType<typeof setTimeout>
  private sessionToken: string | null = null
  private generation = 0
  private connecting = false
  private attempts = 0
  private lastReceived = 0
  private lastRequest = ""
  private hadConnection = false
  private recovering = false
  private authCleanup?: () => void
  private snapshot: LiveMessage = EMPTY_FEED
  constructor(
    private options: {
      url: string
      readToken: () => Promise<string | null>
      onAuth: (callback: () => void) => () => void
      socket: (url: string) => Socket
      visible: () => boolean
      now?: () => number
    }
  ) {}
  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private now = () => this.options.now?.() ?? Date.now()
  private publish(next: LiveMessage) {
    this.snapshot = next
    for (const listener of this.listeners) listener()
  }
  setRequest(id: string, request: FeedRequest | null) {
    clearTimeout(this.stopTimer)
    if (request) this.requests.set(id, request)
    else this.requests.delete(id)
    if (!this.requests.size) {
      this.stopTimer = setTimeout(() => this.stop(), 0)
      return
    }
    if (!this.authCleanup) {
      this.authCleanup = this.options.onAuth(() => {
        setTimeout(() => {
          if (this.requests.size) void this.authenticate()
        }, 0)
      })
      this.heartbeatTimer = setInterval(() => {
        if (this.socket?.readyState === 1) {
          if (this.now() - this.lastReceived > MARKET.staleConnectionMs) {
            this.socket.close()
            return
          }
          if (this.options.visible())
            this.socket.send(JSON.stringify({ type: "ping" }))
        }
      }, MARKET.heartbeatMs)
      void this.authenticate()
    } else this.update()
  }
  private combined() {
    const requests = [...this.requests.values()],
      ranked = requests.find((r) => r.universe)
    return {
      keys: [...new Set(requests.flatMap((r) => r.keys))].sort(),
      universe: ranked?.universe,
      sort: ranked?.sort ?? "gainers",
    }
  }
  private update() {
    const request = this.combined(),
      serialized = JSON.stringify(request)
    if (serialized === this.lastRequest || this.socket?.readyState !== 1) return
    this.lastRequest = serialized
    this.publish({
      ...this.snapshot,
      state: request.universe ? "Connecting" : this.snapshot.state,
      rankings: undefined,
      quotes: Object.fromEntries(
        Object.entries(this.snapshot.quotes ?? {}).filter(([key]) =>
          request.keys.includes(key)
        )
      ),
      candles: Object.fromEntries(
        Object.entries(this.snapshot.candles ?? {}).filter(([key]) =>
          request.keys.includes(key)
        )
      ),
    })
    this.socket.send(JSON.stringify({ type: "update", ...request }))
  }
  private async authenticate() {
    const generation = this.generation,
      token = await this.options.readToken().catch(() => null)
    if (generation !== this.generation || !this.requests.size) return
    if (
      token === this.sessionToken &&
      (this.socket || this.connecting || this.retryTimer)
    )
      return
    this.disconnect()
    this.sessionToken = token
    this.publish({
      ...EMPTY_FEED,
      state: token ? "Connecting" : "Authentication required",
    })
    if (token) this.connect()
  }
  private connect() {
    if (
      !this.requests.size ||
      !this.sessionToken ||
      this.connecting ||
      this.socket
    )
      return
    this.connecting = true
    const generation = this.generation
    let socket: Socket
    try {
      socket = this.options.socket(this.options.url)
    } catch {
      this.connecting = false
      this.publish({
        ...this.snapshot,
        state: "Snapshot",
        code: "INVALID_INPUT",
        reason: "Configure a valid live-feed WebSocket URL.",
      })
      return
    }
    this.socket = socket
    this.handshakeTimer = setTimeout(() => {
      if (this.socket === socket) socket.close()
    }, 90000)
    socket.onopen = () => {
      if (generation !== this.generation || this.socket !== socket) return
      this.connecting = false
      clearTimeout(this.handshakeTimer)
      this.lastReceived = this.now()
      const request = this.combined()
      this.lastRequest = JSON.stringify(request)
      socket.send(JSON.stringify({ token: this.sessionToken, ...request }))
    }
    socket.onmessage = (event) => {
      if (generation !== this.generation || this.socket !== socket) return
      try {
        const raw = JSON.parse(String(event.data)) as LiveMessage
        if (!states.has(raw.state)) throw new Error("Invalid feed state")
        this.lastReceived = this.now()
        if (
          raw.heartbeatAt &&
          !raw.quotes &&
          !raw.rankings &&
          raw.state === this.snapshot.state &&
          raw.priceState === this.snapshot.priceState
        )
          return
        const previous = this.snapshot
        let epoch = previous.epoch ?? 0
        if (raw.state === "Reconnecting") this.recovering = this.hadConnection
        if (
          (previous.state === "Market closed" ||
            previous.priceState === "Market closed") &&
          (raw.state === "Live" || raw.priceState === "Live")
        )
          this.recovering = this.hadConnection
        if (
          raw.state === "Live" ||
          raw.priceState === "Live" ||
          raw.state === "Market closed"
        ) {
          if (this.recovering) {
            epoch++
            this.recovering = false
          }
          this.hadConnection = true
          this.attempts = 0
        }
        const quotes = mergeQuotes(previous.quotes ?? {}, raw.quotes ?? {})
        const candles = { ...previous.candles }
        for (const [key, rows] of Object.entries(raw.candles ?? {})) {
          if (!Array.isArray(rows)) throw new Error("Invalid candles")
          const observations = new Map(rows.map((c) => [c.time, c.observedAt]))
          const valid = normalizeCandles(
            rows.map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume])
          ).map((c) => ({ ...c, observedAt: observations.get(c.time) }))
          candles[key] = [
            ...new Map(
              [...(candles[key] ?? []), ...valid].map((c) => [c.time, c])
            ).values(),
          ]
            .sort((a, b) => a.time.localeCompare(b.time))
            .slice(-MARKET.maxMinuteBars)
        }
        this.publish({ ...previous, ...raw, quotes, candles, epoch })
      } catch {
        socket.close()
      }
    }
    socket.onclose = (event) => {
      if (generation !== this.generation || this.socket !== socket) return
      this.socket = undefined
      this.connecting = false
      clearTimeout(this.handshakeTimer)
      if (event.code === 1008) {
        this.publish({
          ...EMPTY_FEED,
          state: "Authentication required",
          epoch: this.snapshot.epoch,
        })
        return
      }
      if (!this.requests.size) return
      this.recovering = this.hadConnection
      this.publish({
        ...this.snapshot,
        state: "Reconnecting",
        priceState: "Reconnecting",
      })
      clearTimeout(this.retryTimer)
      this.retryTimer = setTimeout(
        () => {
          this.retryTimer = undefined
          this.connect()
        },
        Math.min(MARKET.retryMaxMs, 1000 * 2 ** this.attempts++)
      )
    }
    socket.onerror = () => socket.close()
  }
  private disconnect() {
    this.generation++
    clearTimeout(this.retryTimer)
    clearTimeout(this.handshakeTimer)
    this.retryTimer = undefined
    const socket = this.socket
    this.socket = undefined
    this.connecting = false
    socket?.close()
    this.lastRequest = ""
  }
  stop() {
    this.disconnect()
    clearInterval(this.heartbeatTimer)
    this.authCleanup?.()
    this.authCleanup = undefined
    this.sessionToken = null
    this.hadConnection = false
    this.recovering = false
    this.publish(EMPTY_FEED)
  }
}
