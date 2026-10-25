"use client"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SetStateAction,
} from "react"
import { browserDatabase } from "@/lib/stox/supabase-browser"
import type { NotificationPage, OrderNotification } from "@/lib/stox/domain"
import { mergeNotifications, notificationToast } from "@/lib/stox/notifications"

const emptyEvents: OrderNotification[] = [],
  emptyReads = new Map<string, string>()
function useOwnedState<T>(
  ownerId: string | null,
  initial: T
): [T, (update: SetStateAction<T>) => void] {
  const [state, setState] = useState({ ownerId, value: initial })
  const update = useCallback(
    (value: SetStateAction<T>) =>
      setState((previous) => {
        const base = previous.ownerId === ownerId ? previous.value : initial
        return {
          ownerId,
          value:
            typeof value === "function"
              ? (value as (previous: T) => T)(base)
              : value,
        }
      }),
    [ownerId, initial]
  )
  return [state.ownerId === ownerId ? state.value : initial, update]
}

export function useOrderNotifications(
  userId: string | null,
  onExecution: () => void,
  notify: (message: string) => void
) {
  const [notifications, setNotifications] = useOwnedState(userId, emptyEvents)
  const [unreadCount, setUnreadCount] = useOwnedState(userId, 0)
  const [notificationError, setNotificationError] = useOwnedState<
    string | null
  >(userId, null)
  const [notificationsLoading, setLoading] = useOwnedState(userId, true)
  const [throughId, setThroughId] = useOwnedState<string | null>(userId, null)
  const [readOverrides, setReadOverrides] = useOwnedState(userId, emptyReads)
  const [readThrough, setReadThrough] = useOwnedState<string | null>(
    userId,
    null
  )
  const owner = useRef<string | null>(null),
    epoch = useRef(0),
    revision = useRef(0)
  const seen = useRef(new Set<string>()),
    initialBoundary = useRef<string | null>(null)
  const announced = useRef(new Set<string>())
  const inFlight = useRef<Promise<void> | null>(null),
    trailing = useRef(false)
  const refreshRef = useRef<() => Promise<void>>(async () => {})
  const reading = useRef(new Set<string>())
  useEffect(() => {
    owner.current = userId
    epoch.current++
    revision.current++
    seen.current.clear()
    announced.current.clear()
    initialBoundary.current = null
    inFlight.current = null
    trailing.current = false
    reading.current.clear()
    const generation = epoch.current
    return () => {
      owner.current = null
      epoch.current = generation + 1
    }
  }, [userId])
  const request = useCallback(
    async (query = "", body?: unknown): Promise<NotificationPage> => {
      const session = (await browserDatabase()?.auth.getSession())?.data.session
      if (!userId || session?.user.id !== userId || owner.current !== userId)
        throw new Error("Sign in to view notifications.")
      const generation = epoch.current
      const response = await fetch(`/api/notifications${query}`, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      const result = await response.json()
      if (generation !== epoch.current || owner.current !== userId)
        throw new Error("Your account changed. Please retry.")
      if (!response.ok)
        throw new Error(
          result.error?.message ?? "Notifications are unavailable. Retry."
        )
      return result
    },
    [userId]
  )
  const loadNotificationPage = useCallback(
    async (
      options: { before?: string; unread?: boolean; limit?: number } = {}
    ) => {
      const params = new URLSearchParams({
        limit: String(options.limit ?? 20),
        unread: String(options.unread ?? false),
      })
      if (options.before) params.set("before", options.before)
      return request(`?${params}`)
    },
    [request]
  )
  const refreshNotifications = useCallback(async () => {
    if (!userId) return
    if (inFlight.current) {
      trailing.current = true
      return inFlight.current
    }
    const generation = epoch.current,
      started = revision.current
    const task = (async () => {
      try {
        const page = await loadNotificationPage({ limit: 10 })
        if (generation !== epoch.current) return
        if (initialBoundary.current !== null)
          for (const event of [...page.data].reverse()) {
            if (
              BigInt(event.id) > BigInt(initialBoundary.current) &&
              !announced.current.has(event.id)
            ) {
              announced.current.add(event.id)
              notify(notificationToast(event))
              if (event.kind === "executed") onExecution()
            }
          }
        initialBoundary.current ??= page.throughId ?? "0"
        for (const event of page.data) seen.current.add(event.id)
        setNotifications((prev) => mergeNotifications(prev, page.data))
        if (started === revision.current) {
          setUnreadCount(page.unreadCount)
          setThroughId(page.throughId)
        } else trailing.current = true
        setNotificationError(null)
      } catch (error) {
        if (generation === epoch.current)
          setNotificationError(
            error instanceof Error
              ? error.message
              : "Notifications are unavailable."
          )
      } finally {
        if (generation === epoch.current) {
          setLoading(false)
          inFlight.current = null
          if (trailing.current) {
            trailing.current = false
            void refreshRef.current()
          }
        }
      }
    })()
    inFlight.current = task
    return task
  }, [
    userId,
    loadNotificationPage,
    setNotifications,
    setUnreadCount,
    setThroughId,
    setNotificationError,
    setLoading,
    notify,
    onExecution,
  ])
  useEffect(() => {
    refreshRef.current = refreshNotifications
  }, [refreshNotifications])
  const applyOrderNotifications = useCallback(
    (events: OrderNotification[], live = false) => {
      if (!owner.current || !events.length) return
      revision.current++
      setNotifications((prev) => mergeNotifications(prev, events))
      for (const event of [...events].reverse()) {
        const known = seen.current.has(event.id)
        const fresh =
          !announced.current.has(event.id) &&
          (live ||
            (initialBoundary.current !== null &&
              BigInt(event.id) > BigInt(initialBoundary.current)))
        seen.current.add(event.id)
        if (event.readAt)
          setReadOverrides((prev) => new Map(prev).set(event.id, event.readAt!))
        if (fresh) {
          announced.current.add(event.id)
          if (!known && !event.readAt) setUnreadCount((count) => count + 1)
          notify(notificationToast(event))
          if (event.kind === "executed") onExecution()
        }
        setThroughId((prev) =>
          !prev || BigInt(event.id) > BigInt(prev) ? event.id : prev
        )
      }
      void refreshRef.current()
    },
    [
      notify,
      onExecution,
      setNotifications,
      setReadOverrides,
      setUnreadCount,
      setThroughId,
    ]
  )
  useEffect(() => {
    if (!userId) return
    let subscribed = false,
      active = true
    const db = browserDatabase()
    const channel = db
      ?.channel(`order-notifications:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "order_notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (!active) return
          const row = payload.new as Record<string, unknown>
          if (row.user_id !== userId) return
          if (typeof row.id === "number" && !Number.isSafeInteger(row.id)) {
            void refreshNotifications()
            return
          }
          if (row.id == null || !row.details) {
            void refreshNotifications()
            return
          }
          const event: OrderNotification = {
            id: String(row.id),
            orderId: row.order_id as string,
            kind: row.kind as OrderNotification["kind"],
            details: row.details as OrderNotification["details"],
            createdAt: row.created_at as string,
            readAt: row.read_at as string | null,
          }
          if (payload.eventType === "INSERT")
            applyOrderNotifications([event], true)
          else {
            revision.current++
            setNotifications((prev) => mergeNotifications(prev, [event]))
            if (event.readAt)
              setReadOverrides((prev) =>
                new Map(prev).set(event.id, event.readAt!)
              )
            void refreshNotifications()
          }
        }
      )
      .subscribe((status) => {
        if (!active) return
        subscribed = status === "SUBSCRIBED"
        if (subscribed) void refreshNotifications()
      })
    void refreshNotifications()
    const focus = () => {
      if (document.visibilityState === "visible") void refreshNotifications()
    }
    const timer = setInterval(() => {
      if (!subscribed && document.visibilityState === "visible")
        void refreshNotifications()
    }, 5000)
    window.addEventListener("focus", focus)
    document.addEventListener("visibilitychange", focus)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener("focus", focus)
      document.removeEventListener("visibilitychange", focus)
      if (channel) void db?.removeChannel(channel)
    }
  }, [
    userId,
    applyOrderNotifications,
    refreshNotifications,
    setNotifications,
    setReadOverrides,
  ])
  const isNotificationRead = (event: OrderNotification) =>
    !!event.readAt ||
    readOverrides.has(event.id) ||
    !!(readThrough && BigInt(event.id) <= BigInt(readThrough))
  async function markNotificationRead(event: OrderNotification) {
    if (isNotificationRead(event) || reading.current.has(event.id)) return
    const generation = epoch.current
    reading.current.add(event.id)
    revision.current++
    setReadOverrides((prev) =>
      new Map(prev).set(event.id, new Date().toISOString())
    )
    setUnreadCount((count) => Math.max(0, count - 1))
    try {
      await request("", { action: "read", id: event.id })
      setNotificationError(null)
    } catch (error) {
      if (generation === epoch.current) {
        setReadOverrides((prev) => {
          const next = new Map(prev)
          next.delete(event.id)
          return next
        })
        setUnreadCount((count) => count + 1)
        setNotificationError(
          error instanceof Error
            ? error.message
            : "Could not mark notification read."
        )
      }
    } finally {
      if (generation === epoch.current) {
        reading.current.delete(event.id)
        void refreshNotifications()
      }
    }
  }
  async function markAllNotificationsRead() {
    if (!throughId || reading.current.has("all")) return
    const generation = epoch.current,
      previous = readThrough,
      previousCount = unreadCount
    reading.current.add("all")
    revision.current++
    setReadThrough(throughId)
    setUnreadCount(0)
    try {
      await request("", { action: "readAll", throughId })
      setNotificationError(null)
    } catch (error) {
      if (generation === epoch.current) {
        setReadThrough(previous)
        setUnreadCount((count) => count + previousCount)
        setNotificationError(
          error instanceof Error
            ? error.message
            : "Could not mark notifications read."
        )
      }
    } finally {
      if (generation === epoch.current) {
        reading.current.delete("all")
        void refreshNotifications()
      }
    }
  }
  return {
    notifications,
    unreadCount,
    notificationError,
    notificationsLoading,
    notificationThroughId: throughId,
    loadNotificationPage,
    refreshNotifications,
    applyOrderNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    isNotificationRead,
  }
}
export type NotificationStore = ReturnType<typeof useOrderNotifications>
