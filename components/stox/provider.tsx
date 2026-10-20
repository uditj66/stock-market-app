"use client"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import type { User } from "@supabase/supabase-js"
import { useLiveFeed } from "@/hooks/use-live-feed"
import { browserDatabase } from "@/lib/stox/supabase-browser"
import type { Account, Quote } from "@/lib/stox/domain"
import { INDEX_KEYS, type Instrument } from "@/lib/stox/catalogue"

type Session = { status: string; asOf: string } | null
type Store = {
  user: User | null
  ready: boolean
  account: Account | null
  quotes: Record<string, Quote>
  instruments: Record<string, Instrument>
  sessions: Record<string, Session>
  loading: boolean
  error: string | null
  notice: string | null
  refresh: () => Promise<void>
  watch: (key: string) => Promise<void>
  trade: (
    key: string,
    side: "buy" | "sell",
    quantity: number,
    id: string
  ) => Promise<void>
  notify: (message: string) => void
  signOut: () => Promise<void>
  setVisibleKeys: (keys: string[]) => void
}
const Context = createContext<Store | null>(null)
export function StoxProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [account, setAccount] = useState<Account | null>(null)
  const [quotes, setQuotes] = useState<Record<string, Quote>>({}),
    [instruments, setInstruments] = useState<Record<string, Instrument>>({}),
    [sessions, setSessions] = useState<Record<string, Session>>({})
  const [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null),
    [visibleKeys, setVisibleKeysState] = useState<string[]>(INDEX_KEYS)
  const abort = useRef<AbortController | null>(null),
    delay = useRef(10000),
    generation = useRef(0),
    tradeLock = useRef(false)
  const notify = useCallback((message: string) => setNotice(message), [])
  const setVisibleKeys = useCallback(
    (keys: string[]) => setVisibleKeysState(keys),
    []
  )
  const mergeInstruments = useCallback(
    (list: Instrument[]) =>
      setInstruments((prev) => ({
        ...prev,
        ...Object.fromEntries(list.map((i) => [i.key, i])),
      })),
    []
  )
  useEffect(() => {
    setReady(true)
    const db = browserDatabase()
    if (!db) return
    const { data } = db.auth.onAuthStateChange((_event, session) => {
      generation.current++
      setUser(session?.user ?? null)
      setAccount(null)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice])
  const accountRequest = useCallback(async (body?: unknown) => {
    const session = await browserDatabase()?.auth.getSession(),
      token = session?.data.session?.access_token
    if (!token)
      throw new Error("Sign in to save watchlists and practise investing.")
    const r = await fetch("/api/account", {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const j = await r.json()
    if (!r.ok)
      throw new Error(j.error?.message ?? "Your account could not be updated.")
    return j
  }, [])
  const loadAccount = useCallback(async () => {
    const current = generation.current
    const j = await accountRequest()
    if (current !== generation.current) return
    setAccount(j.data)
    mergeInstruments(j.instruments ?? [])
  }, [accountRequest, mergeInstruments])
  useEffect(() => {
    if (!user) return
    let active = true
    void loadAccount().catch((e) => {
      if (active) setError(e.message)
    })
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        void loadAccount().catch(() => {})
    }, 300000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [user, loadAccount])
  const keyToken = [
    ...new Set([
      ...INDEX_KEYS,
      ...visibleKeys,
      ...(account?.watchlist ?? []),
      ...(account?.holdings.map((h) => h.key) ?? []),
    ]),
  ]
    .sort()
    .join(",")
  const live = useLiveFeed(keyToken.split(","))
  const streaming = useRef(false)
  useEffect(() => {
    streaming.current = live.state === "Live"
  }, [live.state])
  useEffect(() => {
    if (live.quotes) setQuotes((prev) => ({ ...prev, ...live.quotes }))
  }, [live.quotes])
  const refresh = useCallback(async () => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    try {
      const keys = keyToken.split(","),
        fresh: Record<string, Quote> = {},
        metadata: Instrument[] = []
      let latest: Record<string, Session> = {}
      for (let n = 0; n < keys.length; n += 100) {
        const r = await fetch(
          `/api/market?keys=${encodeURIComponent(keys.slice(n, n + 100).join(","))}`,
          { signal: controller.signal }
        )
        const j = await r.json()
        if (!r.ok)
          throw new Error(
            j.error?.message ?? "Prices are temporarily unavailable."
          )
        Object.assign(fresh, j.data)
        metadata.push(...(j.instruments ?? []))
        latest = j.sessions ?? latest
      }
      if (controller.signal.aborted) return
      setQuotes((prev) => {
        const next = { ...prev }
        for (const [key, quote] of Object.entries(fresh))
          if (
            !prev[key] ||
            Date.parse(quote.asOf) >= Date.parse(prev[key].asOf)
          )
            next[key] = quote
        return next
      })
      mergeInstruments(metadata)
      setSessions(latest)
      setError(null)
      delay.current = 10000
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(
          e instanceof Error ? e.message : "Prices could not be refreshed."
        )
        delay.current = Math.min(delay.current * 2, 120000)
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [keyToken, mergeInstruments])
  useEffect(() => {
    if (!ready) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      if (!active) return
      if (document.visibilityState === "visible" && !streaming.current)
        await refresh()
      if (active) timer = setTimeout(poll, delay.current)
    }
    function visible() {
      if (document.visibilityState === "visible") {
        clearTimeout(timer)
        void poll()
      }
    }
    void poll()
    document.addEventListener("visibilitychange", visible)
    return () => {
      active = false
      clearTimeout(timer)
      abort.current?.abort()
      document.removeEventListener("visibilitychange", visible)
    }
  }, [refresh, ready])
  async function watch(key: string) {
    if (!account) throw new Error("Sign in to save your watchlist.")
    const saved = !account.watchlist.includes(key)
    await accountRequest({ action: "watchlist", key, saved })
    await loadAccount()
    notify(saved ? "Added to watchlist." : "Removed from watchlist.")
  }
  async function trade(
    key: string,
    side: "buy" | "sell",
    quantity: number,
    id: string
  ) {
    if (tradeLock.current) throw new Error("An order is already submitting.")
    tradeLock.current = true
    try {
      await accountRequest({ action: "trade", key, side, quantity, id })
      await loadAccount()
      await refresh()
      notify(`Paper ${side} completed.`)
    } finally {
      tradeLock.current = false
    }
  }
  async function signOut() {
    generation.current++
    await browserDatabase()?.auth.signOut()
    setAccount(null)
    setUser(null)
    notify("Signed out.")
  }
  return (
    <Context.Provider
      value={{
        user,
        ready,
        account,
        quotes,
        instruments,
        sessions,
        loading,
        error,
        notice,
        refresh,
        watch,
        trade,
        notify,
        signOut,
        setVisibleKeys,
      }}
    >
      {children}
    </Context.Provider>
  )
}
export function useStox() {
  const value = useContext(Context)
  if (!value) throw new Error("StoxProvider required")
  return value
}
export function useMarketKeys(keys: string[]) {
  const { setVisibleKeys } = useStox()
  const token = [...new Set(keys)].sort().join(",")
  useEffect(() => {
    setVisibleKeys(token ? token.split(",") : INDEX_KEYS)
    return () => setVisibleKeys(INDEX_KEYS)
  }, [token, setVisibleKeys])
}
