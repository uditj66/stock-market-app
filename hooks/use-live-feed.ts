"use client"
import { useEffect, useId, useSyncExternalStore } from "react"
import { browserDatabase } from "@/lib/stox/supabase-browser"
import { LiveClient, EMPTY_FEED } from "@/lib/stox/live-client"
let client: LiveClient | undefined
function sharedClient() {
  const url = process.env.NEXT_PUBLIC_LIVE_FEED_URL
  if (
    typeof window === "undefined" ||
    process.env.NEXT_PUBLIC_LIVE_FEED_ENABLED !== "true" ||
    !url
  )
    return undefined
  return (client ??= new LiveClient({
    url,
    readToken: async () =>
      (await browserDatabase()?.auth.getSession())?.data.session
        ?.access_token ?? null,
    onAuth: (callback) => {
      const sub = browserDatabase()?.auth.onAuthStateChange(() => callback())
      return () => sub?.data.subscription.unsubscribe()
    },
    socket: (url) => new WebSocket(url),
    visible: () => document.visibilityState === "visible",
  }))
}
const idleSubscribe = () => () => {},
  emptySnapshot = () => EMPTY_FEED
export function useLiveFeed(
  keys: string[],
  universe?: string,
  sort = "gainers"
) {
  const id = useId(),
    token = [...new Set(keys)].sort().join(","),
    feed = sharedClient()
  useEffect(() => {
    feed?.setRequest(id, {
      keys: token.split(",").filter(Boolean),
      universe,
      sort,
    })
    return () => feed?.setRequest(id, null)
  }, [feed, id, token, universe, sort])
  const data = useSyncExternalStore(
    feed?.subscribe ?? idleSubscribe,
    feed?.getSnapshot ?? emptySnapshot,
    emptySnapshot
  )
  return { ...data, epoch: data.epoch ?? 0 }
}
