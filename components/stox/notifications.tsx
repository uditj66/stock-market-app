"use client"
import { useEffect, useState } from "react"
import Link from "next/link"
import { Bell, CheckCircle2, CircleX, Clock3, Pencil } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useIsMobile } from "@/hooks/use-mobile"
import type { OrderNotification } from "@/lib/stox/domain"
import {
  mergeNotifications,
  notificationDescription,
  notificationTitles,
  relativeNotificationTime,
} from "@/lib/stox/notifications"
import { useStox } from "./provider"
import { Heading, LinkButton, Loading, stamp, useClock } from "./ui-patterns"

const icons = {
  placed: Clock3,
  cancelled: CircleX,
  executed: CheckCircle2,
  modified: Pencil,
  rejected: CircleX,
}
function NotificationItems({
  items,
  onSelect,
}: {
  items: OrderNotification[]
  onSelect?: () => void
}) {
  const { isNotificationRead, markNotificationRead } = useStox()
  const now = useClock()
  if (!items.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Bell />
          </EmptyMedia>
          <EmptyTitle>No notifications yet</EmptyTitle>
          <EmptyDescription>
            Your order updates will appear here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  return (
    <ul className="flex flex-col" aria-label="Order notifications">
      {items.map((event) => {
        const Icon = icons[event.kind],
          unread = !isNotificationRead(event)
        return (
          <li key={event.id} className="border-b last:border-b-0">
            <Link
              href={`/activity?order=${encodeURIComponent(event.orderId)}`}
              className="flex gap-3 p-4 hover:bg-muted focus-visible:outline-ring"
              onClick={() => {
                void markNotificationRead(event)
                onSelect?.()
              }}
            >
              <Icon aria-hidden="true" className="mt-1 size-5 shrink-0" />
              <span className="flex min-w-0 flex-1 flex-col gap-2">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {notificationTitles[event.kind]}
                  </span>
                  {unread && <Badge variant="secondary">Unread</Badge>}
                </span>
                <span className="text-sm text-muted-foreground">
                  {notificationDescription(event)}
                </span>
                <time
                  dateTime={event.createdAt}
                  title={stamp(event.createdAt)}
                  className="text-xs text-muted-foreground"
                >
                  {relativeNotificationTime(event.createdAt, now)}
                </time>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
function NotificationPreview({ close }: { close: () => void }) {
  const {
    user,
    notifications,
    unreadCount,
    notificationsLoading,
    notificationError,
    markAllNotificationsRead,
    refreshNotifications,
  } = useStox()
  if (!user)
    return (
      <div className="flex flex-col gap-4 p-4">
        <p>Sign in to view order notifications.</p>
        <Button
          nativeButton={false}
          render={<Link href="/auth" onClick={close} />}
        >
          Sign in
        </Button>
      </div>
    )
  return (
    <>
      <div className="flex items-center justify-between gap-3 px-4">
        <p className="text-sm text-muted-foreground">{unreadCount} unread</p>
        <Button
          variant="ghost"
          size="sm"
          disabled={!unreadCount}
          onClick={() => void markAllNotificationsRead()}
        >
          Mark all read
        </Button>
      </div>
      {notificationError && (
        <div className="px-4">
          <p role="alert" className="text-sm text-destructive">
            {notificationError}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshNotifications()}
          >
            Retry
          </Button>
        </div>
      )}
      <div className="max-h-[min(60dvh,28rem)] overflow-y-auto">
        {notificationsLoading && !notifications.length ? (
          <div
            className="flex flex-col gap-3 p-4"
            aria-label="Loading notifications"
          >
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : (
          <NotificationItems
            items={notifications.slice(0, 10)}
            onSelect={close}
          />
        )}
      </div>
      <Link
        href="/notifications"
        className="block border-t p-4 text-center text-sm text-primary"
        onClick={close}
      >
        View all notifications
      </Link>
    </>
  )
}
export function NotificationBell() {
  const mobile = useIsMobile(),
    [open, setOpen] = useState(false)
  const { user, unreadCount, refreshNotifications } = useStox()
  const trigger = (
    <Button
      variant="ghost"
      size="icon"
      className="relative"
      aria-label={`Notifications, ${user ? unreadCount : 0} unread`}
    >
      <Bell aria-hidden="true" />
      {!!user && unreadCount > 0 && (
        <Badge aria-hidden="true" className="absolute -top-1 -right-1">
          {unreadCount > 99 ? "99+" : unreadCount}
        </Badge>
      )}
    </Button>
  )
  const change = (value: boolean) => {
    setOpen(value)
    if (value) void refreshNotifications()
  }
  return mobile ? (
    <Sheet open={open} onOpenChange={change}>
      <SheetTrigger render={trigger} />
      <SheetContent
        side="bottom"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <SheetHeader>
          <SheetTitle>Notifications</SheetTitle>
        </SheetHeader>
        <NotificationPreview close={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  ) : (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align="end"
        className="w-[min(26rem,calc(100vw-2rem))] gap-0 p-0"
      >
        <PopoverHeader className="p-4">
          <PopoverTitle>Notifications</PopoverTitle>
        </PopoverHeader>
        <NotificationPreview close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}
export function NotificationsPage() {
  const store = useStox()
  const { user, ready, loadNotificationPage, notifications } = store
  const [filter, setFilter] = useState("all")
  const [reload, setReload] = useState(0)
  const [resource, setResource] = useState<{
    owner: string | null
    filter: string
    data: OrderNotification[]
    next: string | null
    error: string
  }>({ owner: null, filter: "all", data: [], next: null, error: "" })
  const [paging, setPaging] = useState(false)
  const current = resource.owner === user?.id && resource.filter === filter
  const items = current ? resource.data : [],
    next = current ? resource.next : null,
    error = current ? resource.error : ""
  const loading = !!user && (!current || paging)
  useEffect(() => {
    if (!user) return
    let active = true
    void loadNotificationPage({ unread: filter === "unread", limit: 20 })
      .then((page) => {
        if (active)
          setResource({
            owner: user.id,
            filter,
            data: page.data,
            next: page.nextCursor,
            error: "",
          })
      })
      .catch((err) => {
        if (active)
          setResource({
            owner: user.id,
            filter,
            data: [],
            next: null,
            error:
              err instanceof Error
                ? err.message
                : "Could not load notifications.",
          })
      })
    return () => {
      active = false
    }
  }, [user, filter, reload, loadNotificationPage])
  async function more() {
    if (loading || !next) return
    const expected = user?.id
    setPaging(true)
    try {
      const page = await loadNotificationPage({
        before: next,
        unread: filter === "unread",
        limit: 20,
      })
      setResource((prev) =>
        prev.owner === expected && prev.filter === filter
          ? {
              ...prev,
              data: mergeNotifications(
                prev.data,
                page.data,
                prev.data.length + page.data.length
              ),
              next: page.nextCursor,
              error: "",
            }
          : prev
      )
    } catch (err) {
      setResource((prev) =>
        prev.owner === expected
          ? {
              ...prev,
              error:
                err instanceof Error
                  ? err.message
                  : "Could not load notifications.",
            }
          : prev
      )
    } finally {
      setPaging(false)
    }
  }
  if (!ready) return <Loading label="Loading notifications" />
  if (!user)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Sign in to view notifications</EmptyTitle>
          <EmptyDescription>Your order updates are private.</EmptyDescription>
        </EmptyHeader>
        <LinkButton href="/auth">Sign in</LinkButton>
      </Empty>
    )
  const additions = notifications.filter(
    (event) =>
      !items.length ||
      items.some((item) => item.id === event.id) ||
      BigInt(event.id) > BigInt(items[0].id)
  )
  const visible = mergeNotifications(
    items,
    additions,
    Math.max(
      20,
      items.length +
        additions.filter((event) => !items.some((item) => item.id === event.id))
          .length
    )
  ).filter((event) => filter !== "unread" || !store.isNotificationRead(event))
  return (
    <div className="flex flex-col gap-6">
      <Heading
        title="Notifications"
        description="Your paper order updates, saved across sessions."
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          aria-label="Notification filter"
          value={[filter]}
          onValueChange={(values) => {
            if (values[0]) setFilter(values[0])
          }}
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="unread">Unread</ToggleGroupItem>
        </ToggleGroup>
        <Button
          variant="outline"
          disabled={!store.unreadCount}
          onClick={() => void store.markAllNotificationsRead()}
        >
          Mark all read
        </Button>
      </div>
      {(error || store.notificationError) && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            {error || store.notificationError}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setReload((value) => value + 1)
              void store.refreshNotifications()
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {loading && !visible.length ? (
        <Skeleton className="h-40" />
      ) : (
        <NotificationItems items={visible} />
      )}
      {next && (
        <Button
          variant="outline"
          disabled={loading}
          onClick={() => void more()}
        >
          {loading ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  )
}
