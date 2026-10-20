import { beforeEach, afterEach, describe, it, expect, vi } from "vitest"
import { LiveClient, validFeedRequest } from "../lib/stox/live-client"
import { fixtureQuote } from "./fixtures"
class Socket {
  readyState = 0
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  onerror: (() => void) | null = null
  send(value: string) {
    this.sent.push(value)
  }
  close() {
    this.readyState = 3
    this.onclose?.({ code: 1000 })
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  emit(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) })
  }
}
let clients: LiveClient[] = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  for (const client of clients) client.stop()
  clients = []
  vi.useRealTimers()
})
function setup() {
  const sockets: Socket[] = [],
    session = { token: "token-1" }
  let auth = () => {}
  const client = new LiveClient({
    url: "wss://example.test",
    readToken: async () => session.token,
    onAuth: (callback) => {
      auth = callback
      return () => {}
    },
    socket: () => {
      const socket = new Socket()
      sockets.push(socket)
      return socket as unknown as WebSocket
    },
    visible: () => true,
  })
  clients.push(client)
  return { client, sockets, session, auth: () => auth() }
}
describe("one shared browser connection", () => {
  it("combines consumers and changes subscriptions without opening more sockets", async () => {
    const { client, sockets } = setup()
    client.setRequest("provider", { keys: ["NSE_EQ|A"] })
    client.setRequest("ranking", { keys: [], universe: "nifty50" })
    client.setRequest("chart", { keys: ["NSE_EQ|B"] })
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(1)
    sockets[0].open()
    expect(JSON.parse(sockets[0].sent[0]).keys).toEqual([
      "NSE_EQ|A",
      "NSE_EQ|B",
    ])
    client.setRequest("ranking", { keys: [], universe: "banknifty" })
    expect(sockets).toHaveLength(1)
    expect(JSON.parse(sockets[0].sent.at(-1)!).type).toBe("update")
    client.setRequest("chart", null)
    expect(sockets[0].readyState).toBe(1)
  })
  it("ignores same-token auth events, clears state on token changes, and keeps only one reconnect timer", async () => {
    const { client, sockets, session, auth } = setup()
    client.setRequest("a", { keys: ["NSE_EQ|A"] })
    await vi.advanceTimersByTimeAsync(0)
    sockets[0].open()
    auth()
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(1)
    sockets[0].close()
    sockets[0].close()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets).toHaveLength(2)
    session.token = "token-2"
    auth()
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(3)
    expect(sockets[1].readyState).toBe(3)
    expect(client.getSnapshot().quotes).toBeUndefined()
  })
  it("does not rerender consumers for unchanged heartbeats or retry provider authentication failures", async () => {
    const { client, sockets } = setup()
    client.setRequest("a", { keys: ["NSE_EQ|A"] })
    await vi.advanceTimersByTimeAsync(0)
    sockets[0].open()
    const q = fixtureQuote("NSE_EQ|A")
    sockets[0].emit({ state: "Live", quotes: { [q.key]: q } })
    const listener = vi.fn(),
      stop = client.subscribe(listener)
    for (let i = 0; i < 10; i++)
      sockets[0].emit({ state: "Live", heartbeatAt: new Date().toISOString() })
    expect(listener).not.toHaveBeenCalled()
    sockets[0].emit({
      state: "Provider authentication required",
      code: "PROVIDER_AUTH",
    })
    expect(client.getSnapshot().state).toBe("Provider authentication required")
    expect(sockets).toHaveLength(1)
    stop()
  })
  it("validates keys and universe names", () => {
    expect(validFeedRequest({ keys: ["NSE_EQ|A"], universe: "nifty50" })).toBe(
      true
    )
    expect(validFeedRequest({ keys: ["bad\nkey"] })).toBe(false)
    expect(validFeedRequest({ keys: [], universe: "toString" })).toBe(false)
  })
})
