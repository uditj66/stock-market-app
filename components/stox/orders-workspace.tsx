"use client"

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  EllipsisVertical,
  ListFilter,
  Pencil,
  ReceiptText,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card"
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableFooter,
} from "@/components/ui/table"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { Skeleton } from "@/components/ui/skeleton"
import { useMarketKeys, useStox } from "./provider"
import { AccountGate, Heading, useClock } from "./ui-patterns"
import {
  Side,
  OrderStatus,
  MarketPrice,
  OrdersEmpty,
  OrderPanel,
} from "./order-components"
import {
  orderUrl,
  readOrdersReturn,
  saveOrdersReturn,
  clearOrdersReturn,
} from "@/lib/stox/orders-routing"
import { money } from "@/lib/stox/domain"
import { displayName } from "@/lib/stox/format"
import {
  emptyOrderFilters,
  filterOrders,
  orderDay,
  orderRows,
  readOrderFilters,
  writeOrderFilters,
  type OrderFilters,
  type OrderRow,
} from "@/lib/stox/orders"

const OrderFiltersPanel = dynamic(() => import("./orders-filters"), {
  loading: () => <Skeleton className="h-80 w-full" />,
})
const statusLabel = {
  open: "Open",
  filled: "Successful",
  cancelled: "Cancelled",
  rejected: "Failed",
}
const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
})
const date = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
})
const subscribe = (notify: () => void) => {
  const media = window.matchMedia("(min-width: 1280px)")
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}
const wideSnapshot = () => window.matchMedia("(min-width: 1280px)").matches
const serverSnapshot = () => false
type Mode = "details" | "modify" | "cancel" | "market"

export function OrdersWorkspace() {
  const { user } = useStox()
  return <OrdersContent key={user?.id ?? "guest"} />
}
function OrdersContent() {
  const { account, instruments, cancelOrder, user } = useStox()
  const pathname = usePathname()
  const router = useRouter()
  const params = useSearchParams()
  const all = pathname === "/activity/all"
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [restored] = useState(() =>
    typeof window !== "undefined" && user
      ? readOrdersReturn(sessionStorage, user.id)
      : null
  )
  const returnFocusId = useRef<string | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const filters = readOrderFilters(new URLSearchParams(params.toString()))
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [expanded, setExpanded] = useState(true)
  const [mode, setMode] = useState<Mode>("details")
  const [busy, setBusy] = useState(false)
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkResults, setBulkResults] = useState<
    Array<{ id: string; message: string; failed: boolean }>
  >([])
  const [limit, setLimit] = useState({
    token: params.toString(),
    count:
      restored?.url === `${pathname}${params.size ? `?${params}` : ""}`
        ? restored.count
        : 50,
  })
  const wide = useSyncExternalStore(subscribe, wideSnapshot, serverSnapshot)
  const now = useClock()
  const rows = useMemo(() => (account ? orderRows(account) : []), [account])
  const open = rows.filter((order) => order.status === "open")
  const selected = rows.find((order) => order.id === selectedId)
  const filterToken = JSON.stringify(filters)
  const filtered = useMemo(
    () =>
      filterOrders(rows, JSON.parse(filterToken) as OrderFilters, instruments),
    [rows, filterToken, instruments]
  )
  const token = params.toString()
  const count = limit.token === token ? limit.count : 50
  const visible = filtered.slice(0, count)
  const groups = new Map<string, OrderRow[]>()
  for (const order of visible) {
    const day = orderDay(order.createdAt)
    const group = groups.get(day)
    if (group) group.push(order)
    else groups.set(day, [order])
  }
  const selectedOpen = open.filter((order) => selection.has(order.id))
  useMarketKeys([
    ...(!all ? open.map((order) => order.key) : []),
    ...(selected ? [selected.key] : []),
  ])
  function update(change: (next: URLSearchParams) => void, replace = false) {
    if (busy) return
    const next = new URLSearchParams(window.location.search)
    change(next)
    const url = `${pathname}${next.size ? `?${next}` : ""}`
    if (replace) window.history.replaceState(null, "", url)
    else window.history.pushState(null, "", url)
  }

  const restoredScroll = useRef(false)
  useEffect(() => {
    if (
      restoredScroll.current ||
      !restored ||
      !account ||
      restored.url !== pathname + (params.size ? `?${params}` : "")
    )
      return
    const frame = requestAnimationFrame(() => {
      restoredScroll.current = true
      window.scrollTo({ top: restored.scrollY, behavior: "instant" })
      document
        .getElementById(`order-${restored.orderId}`)
        ?.querySelector<HTMLAnchorElement>("a")
        ?.focus({ preventScroll: true })
      if (user) clearOrdersReturn(sessionStorage, user.id)
    })
    return () => cancelAnimationFrame(frame)
  }, [account, restored, pathname, params, user])
  function remember(order: OrderRow) {
    if (user)
      saveOrdersReturn(sessionStorage, user.id, {
        url: pathname + window.location.search,
        count,
        scrollY: window.scrollY,
        orderId: order.id,
      })
  }
  function navigateRow(
    event: React.MouseEvent<HTMLTableRowElement>,
    order: OrderRow
  ) {
    if (
      busy ||
      event.defaultPrevented ||
      (event.target as HTMLElement).closest(
        'a,button,input,[role="checkbox"],[role="menuitem"],[data-order-action]'
      ) ||
      window.getSelection()?.toString()
    )
      return
    remember(order)
    if (event.metaKey || event.ctrlKey)
      window.open(orderUrl(order.id), "_blank", "noopener")
    else router.push(orderUrl(order.id))
  }
  function orderLink(order: OrderRow) {
    return (
      <Link
        className="orders-company-link"
        href={orderUrl(order.id)}
        onClick={(event) => {
          if (busy) event.preventDefault()
          else remember(order)
        }}
      >
        {company(order)}
      </Link>
    )
  }

  function choose(order: OrderRow, nextMode: Mode = "details") {
    if (busy) return
    setMode(nextMode)
    setSelectedId(order.id)
  }
  function close() {
    if (busy) return
    returnFocusId.current = selectedId
    setSelectedId(null)
    setMode("details")
  }
  function apply(nextFilters: OrderFilters, replace = false) {
    update((next) => {
      writeOrderFilters(next, nextFilters)
    }, replace)
  }
  async function bulkCancel() {
    if (busy) return
    const targets = [...selectedOpen]
    setBusy(true)
    setBulkResults([])
    for (const order of targets) {
      if (!alive.current) break
      let failed = false,
        message = "Cancelled or already completed."
      try {
        await cancelOrder(order.id)
      } catch (error) {
        failed = true
        message =
          error instanceof Error ? error.message : "Cancellation failed. Retry."
      }
      setBulkResults((previous) => [
        ...previous,
        { id: order.id, message, failed },
      ])
      if (!failed)
        setSelection((previous) => {
          const next = new Set(previous)
          next.delete(order.id)
          return next
        })
    }
    setBusy(false)
  }
  function company(order?: OrderRow) {
    if (!order) return "Order unavailable"
    return instruments[order.key]
      ? displayName(instruments[order.key].name)
      : order.key
  }
  const panel = selected ? (
    <OrderPanel
      key={`${selected.id}-${mode}`}
      order={selected}
      mode={mode}
      setMode={setMode}
      onBusy={setBusy}
      onClose={close}
    />
  ) : null
  const execution = account?.execution
  const filterCount = [
    filters.product.length,
    filters.type.length,
    filters.company.length,
    filters.status.length,
    filters.side.length,
    filters.from || filters.to,
  ].filter(Boolean).length
  return (
    <div className="orders-workspace flex min-w-0 flex-col gap-6">
      <Heading
        title="Orders"
        description="Your paper orders, from placement to execution."
      />
      <AccountGate layout="orders">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Badge variant="secondary">Paper trading</Badge>
            <span className="text-xs text-muted-foreground">
              All times in IST
            </span>
          </div>
          {all ? (
            <Link href="/activity" className="orders-back-link">
              <ArrowLeft aria-hidden="true" className="size-4" />
              Open orders
            </Link>
          ) : null}
        </div>
        {open.length > 0 ? (
          <Alert>
            <AlertTitle>Limit orders stay active until cancelled</AlertTitle>
            <AlertDescription>
              {!execution || now - execution.lastDiscovery > 15000
                ? "Order matching service unavailable. Orders remain open and reserved until fresh matching resumes."
                : execution.state === "degraded"
                  ? "Order matching is degraded. Fresh quotes are required; fills may be delayed."
                  : execution.state === "market_closed"
                    ? "Exchange session closed. Open limits resume during the next verified regular session."
                    : "Monitoring fresh market quotes for your open orders."}
            </AlertDescription>
          </Alert>
        ) : null}
        {all ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-xl font-semibold">
                All Orders{" "}
                <span className="text-muted-foreground">
                  ({filtered.length})
                </span>
              </h2>
              <div className="orders-controls flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <InputGroup className="w-full sm:w-64">
                  <InputGroupInput
                    name="q"
                    autoComplete="off"
                    aria-label="Search orders by company"
                    placeholder="Search company…"
                    value={filters.search}
                    onChange={(event) =>
                      apply({ ...filters, search: event.target.value }, true)
                    }
                  />
                  <InputGroupAddon align="inline-start">
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                </InputGroup>
                <Button variant="outline" onClick={() => setFiltersOpen(true)}>
                  <ListFilter data-icon="inline-start" />
                  Filters
                  {filterCount ? (
                    <Badge variant="secondary">{filterCount}</Badge>
                  ) : null}
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                ["product", "type", "company", "status", "side"] as const
              ).flatMap((category) =>
                filters[category].map((value) => (
                  <Button
                    key={`${category}-${value}`}
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      apply({
                        ...filters,
                        [category]: filters[category].filter(
                          (item) => item !== value
                        ),
                      })
                    }
                  >
                    {category === "company"
                      ? (instruments[value]?.symbol ?? value)
                      : category === "status"
                        ? statusLabel[value as keyof typeof statusLabel]
                        : value === "equity"
                          ? "Stocks"
                          : value === "etf"
                            ? "ETF"
                            : value}
                    <X data-icon="inline-end" />
                    <span className="sr-only">Remove {category} filter</span>
                  </Button>
                ))
              )}
              {filters.from || filters.to ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => apply({ ...filters, from: "", to: "" })}
                >
                  {filters.from || "Any date"} – {filters.to || "Any date"}
                  <X data-icon="inline-end" />
                  <span className="sr-only">Remove date filter</span>
                </Button>
              ) : null}
              {filterCount || filters.search ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => apply(emptyOrderFilters)}
                >
                  Clear all
                </Button>
              ) : null}
            </div>
            {visible.length ? (
              [...groups].map(([day, orders]) => (
                <section key={day} className="flex min-w-0 flex-col gap-3">
                  <h3 className="font-semibold">
                    {day
                      ? date.format(new Date(`${day}T12:00:00+05:30`))
                      : "Date unavailable"}
                  </h3>
                  <div className="orders-grid-table orders-history-table rounded-xl border">
                    <Table>
                      <colgroup>
                        {[30, 17, 11, 8, 13, 11, 10].map((width, index) => (
                          <col key={index} style={{ width: `${width}%` }} />
                        ))}
                      </colgroup>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Company</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Buy/Sell</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="text-right">
                            Avg. price
                          </TableHead>
                          <TableHead>Time (IST)</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {orders.map((order) => (
                          <TableRow
                            key={order.id}
                            id={`order-${order.id}`}
                            className="orders-clickable-row"
                            onClick={(event) => navigateRow(event, order)}
                            tabIndex={-1}
                            data-state={
                              selectedId === order.id ? "selected" : undefined
                            }
                          >
                            <TableCell>
                              {orderLink(order)}
                              <span className="block text-xs text-muted-foreground">
                                {instruments[order.key]?.exchange}
                              </span>
                            </TableCell>
                            <TableCell>
                              Paper ·{" "}
                              {order.orderType === "limit" ? "Limit" : "Market"}
                            </TableCell>
                            <TableCell>
                              <Side side={order.side} />
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {order.quantity}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {money(
                                order.pricePaise == null
                                  ? null
                                  : order.pricePaise / 100
                              )}
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {Number.isFinite(Date.parse(order.createdAt))
                                ? time.format(new Date(order.createdAt))
                                : "—"}
                            </TableCell>
                            <TableCell>
                              <OrderStatus order={order} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </section>
              ))
            ) : (
              <OrdersEmpty
                title={rows.length ? "No matching orders" : "No orders yet"}
                description={
                  rows.length
                    ? "Try another company or clear your filters."
                    : "Your paper buys and sells will appear here."
                }
              />
            )}
            {filtered.length > count ? (
              <Button
                variant="outline"
                onClick={() => setLimit({ token, count: count + 50 })}
              >
                Load more orders
              </Button>
            ) : null}
          </>
        ) : (
          <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="flex min-w-0 flex-col gap-5">
              <Collapsible open={expanded} onOpenChange={setExpanded}>
                <div className="mb-5 flex items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold">
                    Open Orders ({open.length})
                  </h2>
                  <CollapsibleTrigger
                    render={<Button variant="ghost" size="sm" />}
                  >
                    {expanded ? "Hide" : "Show"}
                    <ChevronDown data-icon="inline-end" />
                  </CollapsibleTrigger>
                </div>
                <CollapsibleContent>
                  {open.length ? (
                    <div
                      className="orders-grid-table rounded-xl border"
                      role="region"
                      aria-label="Open paper orders"
                      tabIndex={0}
                    >
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>
                              <Checkbox
                                aria-label="Select all open orders"
                                checked={selectedOpen.length === open.length}
                                indeterminate={
                                  selectedOpen.length > 0 &&
                                  selectedOpen.length < open.length
                                }
                                disabled={busy}
                                onCheckedChange={(checked) =>
                                  setSelection(
                                    checked
                                      ? new Set(open.map((order) => order.id))
                                      : new Set()
                                  )
                                }
                              />
                            </TableHead>
                            <TableHead>Company</TableHead>
                            <TableHead>Buy/Sell</TableHead>
                            <TableHead className="text-right">Qty</TableHead>
                            <TableHead className="text-right">
                              Mkt price
                            </TableHead>
                            <TableHead className="text-right">
                              Order price
                            </TableHead>
                            <TableHead>Type</TableHead>
                            <TableHead>
                              <span className="sr-only">Actions</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {open.map((order) => (
                            <TableRow
                              key={order.id}
                              id={`order-${order.id}`}
                              className="orders-clickable-row"
                              onClick={(event) => navigateRow(event, order)}
                              tabIndex={-1}
                              data-state={
                                selection.has(order.id) ||
                                selectedId === order.id
                                  ? "selected"
                                  : undefined
                              }
                            >
                              <TableCell data-order-action>
                                <Checkbox
                                  aria-label={`Select ${company(order)} ${order.side} order`}
                                  checked={selection.has(order.id)}
                                  disabled={busy}
                                  onCheckedChange={(checked) =>
                                    setSelection((previous) => {
                                      const next = new Set(previous)
                                      if (checked) next.add(order.id)
                                      else next.delete(order.id)
                                      return next
                                    })
                                  }
                                />
                              </TableCell>
                              <TableCell>
                                {orderLink(order)}
                                <span className="block text-xs text-muted-foreground">
                                  {instruments[order.key]?.exchange}
                                </span>
                              </TableCell>
                              <TableCell>
                                <Side side={order.side} />
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                0/{order.quantity}
                              </TableCell>
                              <TableCell className="text-right">
                                <MarketPrice instrumentKey={order.key} />
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {money(
                                  order.limitPricePaise == null
                                    ? null
                                    : order.limitPricePaise / 100
                                )}
                              </TableCell>
                              <TableCell>Limit</TableCell>
                              <TableCell>
                                <DropdownMenu>
                                  <DropdownMenuTrigger
                                    openOnHover
                                    delay={100}
                                    closeDelay={150}
                                    render={
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={`Actions for ${company(order)} ${order.side} order`}
                                        disabled={busy}
                                      />
                                    }
                                  >
                                    <EllipsisVertical />
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuGroup>
                                      <DropdownMenuItem
                                        onClick={() => choose(order, "market")}
                                      >
                                        <ArrowUpRight />
                                        {order.side === "buy"
                                          ? "Buy"
                                          : "Sell"}{" "}
                                        at Market
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => choose(order, "modify")}
                                      >
                                        <Pencil />
                                        Modify Order
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => choose(order, "cancel")}
                                      >
                                        <Trash2 />
                                        Cancel Order
                                      </DropdownMenuItem>
                                    </DropdownMenuGroup>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuGroup>
                                      <DropdownMenuItem
                                        render={
                                          <Link href={orderUrl(order.id)} />
                                        }
                                        onClick={() => remember(order)}
                                      >
                                        <ReceiptText />
                                        View Details
                                      </DropdownMenuItem>
                                    </DropdownMenuGroup>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                        {selectedOpen.length ? (
                          <TableFooter>
                            <TableRow>
                              <TableCell colSpan={8}>
                                <div className="flex items-center gap-3">
                                  <Button
                                    disabled={busy}
                                    onClick={() => {
                                      setBulkResults([])
                                      setBulkOpen(true)
                                    }}
                                  >
                                    <Trash2 data-icon="inline-start" />
                                    {selectedOpen.length === 1
                                      ? "Cancel order"
                                      : `Cancel selected (${selectedOpen.length})`}
                                  </Button>
                                  <span className="text-sm text-muted-foreground">
                                    {selectedOpen.length} selected
                                  </span>
                                </div>
                              </TableCell>
                            </TableRow>
                          </TableFooter>
                        ) : null}
                      </Table>
                    </div>
                  ) : (
                    <OrdersEmpty
                      title="No open orders"
                      description="Your pending limit orders will appear here until filled or cancelled."
                    />
                  )}
                </CollapsibleContent>
              </Collapsible>
              <Link
                id="orders-view-link"
                className="orders-all-link self-start"
                href="/activity/all"
              >
                All Orders
                <ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
            {wide ? (
              <aside
                className="sticky top-6 min-w-0"
                aria-label="Order workspace"
              >
                {panel ?? (
                  <Card className="min-h-[480px]">
                    <CardHeader>
                      <CardTitle>Order Actions</CardTitle>
                      <CardDescription>
                        Use an order’s menu to manage it.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-1 items-center">
                      <OrdersEmpty
                        title={
                          selectedId
                            ? "Order unavailable"
                            : "Choose an order action"
                        }
                        description={
                          selectedId
                            ? "This order could not be found on your account."
                            : "Use the three-dot menu to modify, cancel, or execute an open order."
                        }
                        pointer
                      />
                    </CardContent>
                  </Card>
                )}
              </aside>
            ) : null}
          </div>
        )}
        <Sheet
          open={!!selectedId && (!wide || all)}
          onOpenChange={(value) => {
            if (!value) close()
          }}
        >
          <SheetContent
            className="overflow-y-auto overscroll-contain data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
            showCloseButton={!busy}
            finalFocus={() =>
              document
                .getElementById(`order-${returnFocusId.current ?? selectedId}`)
                ?.querySelector<HTMLElement>(
                  '[data-slot="dropdown-menu-trigger"]'
                ) ?? document.getElementById("orders-view-link")
            }
          >
            <SheetHeader>
              <SheetTitle>Order Details</SheetTitle>
              <SheetDescription>
                Review this paper order and its execution.
              </SheetDescription>
            </SheetHeader>
            {panel ?? (
              <OrdersEmpty
                title="Order unavailable"
                description="This order could not be found on your account."
              />
            )}
          </SheetContent>
        </Sheet>
        <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
          <SheetContent className="gap-0 overflow-hidden data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription>
                Find orders by product, type, date, company, status, or side.
              </SheetDescription>
            </SheetHeader>
            {filtersOpen ? (
              <OrderFiltersPanel
                filters={filters}
                rows={rows}
                onApply={(value) => {
                  apply(value)
                  setFiltersOpen(false)
                }}
              />
            ) : null}
          </SheetContent>
        </Sheet>
        <Dialog
          open={bulkOpen}
          onOpenChange={(value) => {
            if (!busy) setBulkOpen(value)
          }}
        >
          <DialogContent showCloseButton={!busy}>
            <DialogHeader>
              <DialogTitle>Cancel selected orders</DialogTitle>
              <DialogDescription>
                Cancel {selectedOpen.length} selected open paper orders. Filled
                orders cannot be cancelled.
              </DialogDescription>
            </DialogHeader>
            <div
              aria-live="polite"
              className="flex max-h-72 flex-col gap-3 overflow-y-auto"
            >
              {bulkResults.map((result) => (
                <p key={result.id} className="text-sm">
                  {company(rows.find((order) => order.id === result.id)!)}:{" "}
                  {result.failed ? "Failed — " : ""}
                  {result.message}
                </p>
              ))}
            </div>
            <Button
              disabled={busy || !selectedOpen.length}
              onClick={() => void bulkCancel()}
            >
              {busy ? <Spinner data-icon="inline-start" /> : null}
              {busy
                ? "Cancelling…"
                : bulkResults.length
                  ? "Retry remaining cancellations"
                  : `Confirm cancel (${selectedOpen.length})`}
            </Button>
          </DialogContent>
        </Dialog>
      </AccountGate>
    </div>
  )
}
