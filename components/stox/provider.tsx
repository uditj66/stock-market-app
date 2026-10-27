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
import {
  useOrderNotifications,
  type NotificationStore,
} from "@/hooks/use-order-notifications"
import { mergeQuotes } from "@/lib/stox/quote-state"
import type { FeedState } from "@/lib/stox/live"
import { browserDatabase } from "@/lib/stox/supabase-browser"
import {
  money,
  type Account,
  type PaperOrder,
  type Quote,
} from "@/lib/stox/domain"
import { applyWatchlist, reconcileAccount } from "@/lib/stox/account-state"
import { INDEX_KEYS, type Instrument } from "@/lib/stox/catalogue"
import { MARKET } from "@/lib/stox/market-config"
import { readMarketKind, writeMarketCache } from "@/lib/stox/market-storage"

type Session = { status: string; asOf: string } | null
type Store = NotificationStore & {
  user: User | null
  ready: boolean
  account: Account | null
  accountStatus: "loading" | "ready" | "error" | "guest"
  accountError: string | null
  retryAccount: () => Promise<void>
  quotes: Record<string, Quote>
  feedState: FeedState
  instruments: Record<string, Instrument>
  sessions: Record<string, Session>
  loading: boolean
  error: string | null
  notice: string | null
  refresh: () => Promise<void>
  watch: (
    key: string,
    options?: { saved?: boolean; notify?: boolean; instrument?: Instrument }
  ) => Promise<void>
  trade: (
    key: string,
    side: "buy" | "sell",
    quantity: number,
    id: string,
    options?: { orderType: "market" | "limit"; limitPricePaise?: number }
  ) => Promise<void>
  cancelOrder: (id: string) => Promise<void>
  convertToMarket: (input: {
    id: string
    requestId: string
    expectedVersion: number
  }) => Promise<void>
  modifyOrder: (
    id: string,
    quantity: number,
    limitPricePaise: number,
    requestId: string,
    expectedVersion: number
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
  const [accountStatus, setAccountStatus] =
    useState<Store["accountStatus"]>("loading")
  const [accountError, setAccountError] = useState<string | null>(null)
  const [quotes, setQuotes] = useState<Record<string, Quote>>({}),
    [instruments, setInstruments] = useState<Record<string, Instrument>>({}),
    [sessions, setSessions] = useState<Record<string, Session>>({})
  const [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null),
    [visibleKeys, setVisibleKeysState] = useState<string[]>(INDEX_KEYS)
  const abort = useRef<AbortController | null>(null),
    delay = useRef<number>(MARKET.quotePollMs),
    generation = useRef(0),
    tradeLock = useRef(false)
  const owner = useRef<string | null>(null),
    accountInFlight = useRef<Promise<void> | null>(null),
    watchLocks = useRef(new Map<string, symbol>()),
    watchChanges = useRef(new Map<string, boolean>())
  const notify = useCallback((message: string) => setNotice(message), [])
  const persistenceKeys = useRef<string[]>(INDEX_KEYS)
  useEffect(() => {
    persistenceKeys.current = [
      ...new Set([...visibleKeys, ...INDEX_KEYS]),
    ].slice(0, 50)
  }, [visibleKeys])
  const setVisibleKeys = useCallback(
    (keys: string[]) => setVisibleKeysState(keys),
    []
  )
  const mergeInstruments = useCallback((list: Instrument[]) => {
    setInstruments((prev) => ({
      ...prev,
      ...Object.fromEntries(list.map((i) => [i.key, i])),
    }))
    for (const i of list
      .filter((i) => persistenceKeys.current.includes(i.key))
      .slice(0, 50))
      void writeMarketCache(`instrument:${i.key}`, "instrument", i)
  }, [])
  useEffect(() => {
    let active = true
    void readMarketKind("quote").then((rows) => {
      if (!active) return
      const restored: Record<string, Quote> = {}
      for (const row of rows) {
        const q = row as Quote
        if (
          q &&
          typeof q.key === "string" &&
          Number.isFinite(Date.parse(q.asOf)) &&
          Number.isFinite(Date.parse(q.receivedAt)) &&
          (q.price === null ||
            (typeof q.price === "number" && Number.isFinite(q.price)))
        )
          restored[q.key] = {
            ...q,
            cached: true,
            verifiedTime: false,
            delivery: undefined,
          }
      }
      setQuotes((current) => mergeQuotes(current, restored))
    })
    void readMarketKind("instrument").then((rows) => {
      if (!active) return
      const restored = rows.filter(
        (r): r is Instrument =>
          !!r &&
          typeof r === "object" &&
          typeof (r as Instrument).key === "string" &&
          typeof (r as Instrument).name === "string" &&
          ["index", "equity", "etf"].includes((r as Instrument).kind)
      )
      setInstruments((current) => ({
        ...Object.fromEntries(restored.map((r) => [r.key, r])),
        ...current,
      }))
    })
    return () => {
      active = false
    }
  }, [])
  const persistQuotes = useRef(quotes)
  useEffect(() => {
    persistQuotes.current = quotes
  }, [quotes])
  useEffect(() => {
    const written = new Map<string, string>()
    const timer = setInterval(() => {
      for (const key of persistenceKeys.current) {
        const q = persistQuotes.current[key]
        if (
          q &&
          !q.cached &&
          written.get(`quote:${key}`) !== JSON.stringify(q)
        ) {
          written.set(`quote:${key}`, JSON.stringify(q))
          void writeMarketCache(`quote:${key}`, "quote", q)
        }
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    const db = browserDatabase()
    if (!db) {
      setReady(true)
      setAccountStatus("guest")
      return
    }
    const { data } = db.auth.onAuthStateChange((_event, session) => {
      const nextOwner = session?.user.id ?? null
      if (owner.current !== nextOwner) {
        generation.current++
        owner.current = nextOwner
        accountInFlight.current = null
        watchLocks.current.clear()
        watchChanges.current.clear()
        setAccount(null)
        setAccountError(null)
        setAccountStatus(nextOwner ? "loading" : "guest")
        setUser(session?.user ?? null)
      }
      if (!nextOwner) setAccountStatus("guest")
      setReady(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice])
  const accountRequest = useCallback(async (body?: unknown, light = false) => {
    const expectedOwner = owner.current
    const expectedGeneration = generation.current
    const session = await browserDatabase()?.auth.getSession(),
      token = session?.data.session?.access_token
    if (!token)
      throw new Error("Sign in to save watchlists and practise investing.")
    if (session?.data.session?.user.id !== expectedOwner)
      throw new Error("Your account changed. Please retry.")
    const r = await fetch(light ? "/api/account?light=1" : "/api/account", {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const j = await r.json()
    if (
      expectedOwner !== owner.current ||
      expectedGeneration !== generation.current
    )
      throw new Error("Your account changed. Please retry.")
    if (!r.ok)
      throw new Error(j.error?.message ?? "Your account could not be updated.")
    return j
  }, [])
  const loadAccount = useCallback(
    async (force = false, light = false) => {
      if (accountInFlight.current) {
        await accountInFlight.current
        if (!force) return
      }
      const current = generation.current
      setAccountError(null)
      const task = (async () => {
        const j = await accountRequest(undefined, light)
        if (current !== generation.current) return
        setAccount((prev) =>
          reconcileAccount(prev, j.data, watchChanges.current)
        )
        setAccountStatus("ready")
        mergeInstruments(j.instruments ?? [])
      })()
      accountInFlight.current = task
      try {
        await task
      } catch (error) {
        if (current === generation.current) {
          setAccountStatus("error")
          setAccountError(
            error instanceof Error
              ? error.message
              : "Your account could not be loaded. Retry the connection."
          )
        }
        throw error
      } finally {
        if (accountInFlight.current === task) accountInFlight.current = null
      }
    },
    [accountRequest, mergeInstruments]
  )
  const retryAccount = useCallback(async () => {
    await loadAccount().catch(() => {})
  }, [loadAccount])
  const refreshExecutionAccount = useCallback(() => {
    void loadAccount(false, true).catch(() => {})
  }, [loadAccount])
  const inbox = useOrderNotifications(
    user?.id ?? null,
    refreshExecutionAccount,
    notify
  )
  const hasOpenOrders =
    account?.orders?.some((order) => order.status === "open") ?? false
  useEffect(() => {
    if (!user) return
    void loadAccount().catch(() => {})
  }, [user, loadAccount])
  useEffect(() => {
    if (!user) return
    const timer = setInterval(
      () => {
        if (document.visibilityState === "visible")
          void loadAccount(false, hasOpenOrders).catch(() => {})
      },
      hasOpenOrders ? 2000 : MARKET.accountPollMs
    )
    const focus = () => {
      void loadAccount(false, true).catch(() => {})
    }
    window.addEventListener("focus", focus)
    const valuationTimer = hasOpenOrders
      ? setInterval(() => {
          if (document.visibilityState === "visible")
            void loadAccount().catch(() => {})
        }, MARKET.accountPollMs)
      : undefined
    return () => {
      clearInterval(timer)
      clearInterval(valuationTimer)
      window.removeEventListener("focus", focus)
    }
  }, [user, loadAccount, hasOpenOrders])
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
    streaming.current = (live.priceState ?? live.state) === "Live"
  }, [live.state, live.priceState])
  useEffect(() => {
    if (live.quotes) setQuotes((prev) => mergeQuotes(prev, live.quotes!))
  }, [live.quotes])
  useEffect(() => {
    if (live.sessions) setSessions(live.sessions)
  }, [live.sessions])
  const refresh = useCallback(async () => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    try {
      const keys = keyToken.split(","),
        fresh: Record<string, Quote> = {},
        metadata: Instrument[] = []
      let latest: Record<string, Session> = {}
      for (let n = 0; n < keys.length; n += MARKET.quoteBatch) {
        const r = await fetch(
          `/api/market?keys=${encodeURIComponent(keys.slice(n, n + MARKET.quoteBatch).join(","))}`,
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
      setQuotes((prev) => mergeQuotes(prev, fresh))
      mergeInstruments(metadata)
      setSessions(latest)
      setError(null)
      delay.current = MARKET.quotePollMs
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(
          e instanceof Error ? e.message : "Prices could not be refreshed."
        )
        delay.current = Math.min(delay.current * 2, MARKET.retryPollMaxMs)
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [keyToken, mergeInstruments])
  useEffect(() => {
    if (!ready) return
    let active = true
    let running = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      if (!active) return
      if (running) return
      running = true
      if (document.visibilityState === "visible" && !streaming.current)
        await refresh()
      running = false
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
  async function watch(
    key: string,
    options?: { saved?: boolean; notify?: boolean; instrument?: Instrument }
  ) {
    if (!account) throw new Error("Sign in to save your watchlist.")
    if (watchLocks.current.has(key)) {
      if (options?.saved !== undefined)
        throw new Error("This listing is being updated. Try again.")
      return
    }
    const lock = Symbol(key)
    if (options?.instrument?.key === key) mergeInstruments([options.instrument])
    watchLocks.current.set(key, lock)
    const saved = options?.saved ?? !account.watchlist.includes(key),
      current = generation.current,
      previous = account.watchlist.includes(key)
    watchChanges.current.set(key, saved)
    setAccount((prev) =>
      prev ? applyWatchlist(prev, watchChanges.current) : prev
    )
    try {
      const response = await accountRequest({ action: "watchlist", key, saved })
      if (current !== generation.current)
        throw new Error("Your account changed. Try again.")
      watchChanges.current.delete(key)
      setAccount((prev) =>
        reconcileAccount(prev, response.data, watchChanges.current)
      )
      if (options?.notify !== false)
        notify(saved ? "Added to watchlist." : "Removed from watchlist.")
    } catch (error) {
      if (current === generation.current) {
        watchChanges.current.delete(key)
        setAccount((prev) =>
          prev ? applyWatchlist(prev, new Map([[key, previous]])) : prev
        )
      }
      throw error
    } finally {
      if (watchLocks.current.get(key) === lock) watchLocks.current.delete(key)
    }
  }
  async function trade(
    key: string,
    side: "buy" | "sell",
    quantity: number,
    id: string,
    options?: { orderType: "market" | "limit"; limitPricePaise?: number }
  ) {
    if (tradeLock.current) throw new Error("An order is already submitting.")
    tradeLock.current = true
    try {
      const result = await accountRequest({
        action: "trade",
        key,
        side,
        quantity,
        id,
        ...options,
      })
      setAccount((prev) =>
        reconcileAccount(prev, result.data, watchChanges.current)
      )
      const order = result.order as PaperOrder
      if (result.notifications)
        inbox.applyOrderNotifications(
          result.notifications.filter(
            (event: import("@/lib/stox/domain").OrderNotification) =>
              (event.kind === "placed" || event.kind === "executed") &&
              (event.details.order.orderVersion ?? 0) === 0
          ),
          true
        )
      else
        notify(
          order.status === "filled"
            ? `Paper ${side} filled at ${money(order.pricePaise == null ? null : order.pricePaise / 100)}.`
            : order.status === "open"
              ? "Limit order open until filled or cancelled."
              : order.status === "rejected"
                ? `Order rejected. ${order.reason ?? "Reservation released."}`
                : "Order cancelled. Reservation released."
        )
    } finally {
      tradeLock.current = false
    }
  }
  async function cancelOrder(id: string) {
    const result = await accountRequest({ action: "cancel", id })
    setAccount((prev) =>
      reconcileAccount(prev, result.data, watchChanges.current)
    )
    if (result.notifications)
      inbox.applyOrderNotifications(
        result.notifications.filter(
          (event: import("@/lib/stox/domain").OrderNotification) =>
            event.kind === "cancelled"
        ),
        true
      )
    else
      notify(
        result.order.status === "cancelled"
          ? "Order cancelled. Reservation released."
          : "Order already completed."
      )
  }
  async function modifyOrder(
    id: string,
    quantity: number,
    limitPricePaise: number,
    requestId: string,
    expectedVersion: number
  ) {
    const result = await accountRequest({
      action: "modify",
      id,
      quantity,
      limitPricePaise,
      requestId,
      expectedVersion,
    })
    setAccount((prev) =>
      reconcileAccount(prev, result.data, watchChanges.current)
    )
    if (result.notifications)
      inbox.applyOrderNotifications(
        result.notifications.filter(
          (event: import("@/lib/stox/domain").OrderNotification) =>
            (event.kind === "modified" || event.kind === "executed") &&
            (event.details.order.orderVersion ?? 0) === expectedVersion + 1
        ),
        true
      )
    else notify("Limit order modified.")
  }
  async function convertToMarket(input: {
    id: string
    requestId: string
    expectedVersion: number
  }) {
    const result = await accountRequest({ action: "convertToMarket", ...input })
    setAccount((prev) =>
      reconcileAccount(prev, result.data, watchChanges.current)
    )
    if (result.notifications)
      inbox.applyOrderNotifications(result.notifications, true)
    else notify("Paper order executed at market.")
  }
  async function signOut() {
    const result = await browserDatabase()?.auth.signOut()
    if (result?.error) throw new Error("Could not sign out. Please retry.")
    generation.current++
    owner.current = null
    accountInFlight.current = null
    watchLocks.current.clear()
    watchChanges.current.clear()
    setAccount(null)
    setAccountStatus("guest")
    setAccountError(null)
    setUser(null)
    notify("Signed out.")
  }
  return (
    <Context.Provider
      value={{
        ...inbox,
        user,
        ready,
        account,
        accountStatus,
        accountError,
        retryAccount,
        quotes,
        feedState: live.priceState ?? live.state,
        instruments,
        sessions,
        loading,
        error,
        notice,
        refresh,
        watch,
        trade,
        cancelOrder,
        convertToMarket,
        modifyOrder,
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
