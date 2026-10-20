"use client"
import { useEffect, useState } from "react"
import { browserDatabase } from "@/lib/stox/supabase-browser"
import type { LiveMessage } from "@/lib/stox/live"
export function useLiveFeed(
  keys: string[],
  universe?: string,
  sort = "gainers"
) {
  const token = [...new Set(keys)].sort().join(",")
  const [data, setData] = useState<LiveMessage>({ state: "Snapshot" })
  const [epoch, setEpoch] = useState(0)
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_LIVE_FEED_URL
    if (process.env.NEXT_PUBLIC_LIVE_FEED_ENABLED !== "true" || !url) return
    let stopped = false,
      socket: WebSocket | undefined,
      timer: ReturnType<typeof setTimeout>,
      attempt = 0,
      generation = 0,
      previousState = "Snapshot",
      wasConnected = false
    const db = browserDatabase()
    async function connect() {
      const current = ++generation
      const session = await db?.auth.getSession()
      if (stopped || current !== generation) return
      const access = session?.data.session?.access_token
      if (!access) {
        setData({ state: "Authentication required" })
        return
      }
      setData({ state: attempt ? "Reconnecting" : "Connecting" })
      const ws = new WebSocket(url!)
      socket = ws
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            token: access,
            keys: token.split(",").filter(Boolean),
            universe,
            sort,
          })
        )
      ws.onmessage = (event) => {
        if (current !== generation) return
        try {
          const message = JSON.parse(event.data) as LiveMessage
          setData((prev) => {
            const candles = { ...prev.candles }
            for (const [key, rows] of Object.entries(message.candles ?? {}))
              candles[key] = [
                ...new Map(
                  [...(candles[key] ?? []), ...rows].map((c) => [c.time, c])
                ).values(),
              ]
                .sort((a, b) => a.time.localeCompare(b.time))
                .slice(-400)
            return {
              ...prev,
              ...message,
              quotes: { ...prev.quotes, ...message.quotes },
              candles,
            }
          })
          if (
            message.state === "Live" &&
            wasConnected &&
            previousState !== "Live"
          ) {
            setEpoch((v) => v + 1)
          }
          if (message.state === "Live") {
            wasConnected = true
            attempt = 0
          }
          previousState = message.state
        } catch {
          socket?.close()
        }
      }
      ws.onclose = (event) => {
        if (!stopped && current === generation) {
          if (event.code === 1008) {
            setData({ state: "Authentication required" })
            return
          }
          previousState = "Reconnecting"
          setData({ state: "Reconnecting" })
          timer = setTimeout(
            () => void connect(),
            Math.min(30000, 1000 * 2 ** attempt++)
          )
        }
      }
      ws.onerror = () => ws.close()
    }
    void connect()
    // Liveness checks while the user is actively viewing the app. Free hosts
    // may sleep when no browser is using the feed.
    const heartbeat = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        socket?.readyState === WebSocket.OPEN
      )
        socket.send(JSON.stringify({ type: "ping" }))
    }, 30000)
    const auth = db?.auth.onAuthStateChange((event) => {
      if (event === "INITIAL_SESSION") return
      generation++
      socket?.close()
      clearTimeout(timer)
      void connect()
    })
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(heartbeat)
      auth?.data.subscription.unsubscribe()
      socket?.close()
    }
  }, [token, universe, sort])
  return { ...data, epoch }
}
