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
import { useSearchParams } from "next/navigation"
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  EllipsisVertical,
  ListFilter,
  MousePointer2,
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
  CardFooter,
} from "@/components/ui/card"
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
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
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
} from "@/components/ui/input-group"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { Skeleton } from "@/components/ui/skeleton"
import { useMarketKeys, useStox } from "./provider"
import {
  AccountGate,
  Heading,
  LinkButton,
  stamp,
  useClock,
} from "./ui-patterns"
import { ModifyForm } from "./modify-order"
import { money } from "@/lib/stox/domain"
import { cn } from "@/lib/utils"
import { stockUrl } from "@/lib/stox/catalogue"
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
  const { account, instruments, cancelOrder } = useStox()
  const params = useSearchParams()
  const all = params.get("view") === "all"
  const selectedId = params.get("order")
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
  const [limit, setLimit] = useState({ token: "", count: 50 })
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
  const token = params.toString().replace(/&?order=[^&]*/, "")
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
    const url = `/activity${next.size ? `?${next}` : ""}`
    if (replace) window.history.replaceState(null, "", url)
    else window.history.pushState(null, "", url)
  }
  function choose(order: OrderRow, nextMode: Mode = "details") {
    if (busy) return
    setMode(nextMode)
    update((next) => next.set("order", order.id))
  }
  function close() {
    if (busy) return
    returnFocusId.current = selectedId
    update((next) => next.delete("order"))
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
            <Button
              variant="ghost"
              onClick={() => {
                close()
                update((next) => next.delete("view"))
              }}
            >
              <ArrowLeft data-icon="inline-start" />
              Open orders
            </Button>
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
              <div className="flex flex-wrap items-center gap-2">
                <InputGroup className="w-full sm:w-64">
                  <InputGroupAddon>
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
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
                  <div className="orders-grid-table rounded-xl border">
                    <Table>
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
                            tabIndex={-1}
                            data-state={
                              selectedId === order.id ? "selected" : undefined
                            }
                          >
                            <TableCell>
                              <Button
                                variant="link"
                                onClick={() => choose(order)}
                              >
                                {company(order)}
                              </Button>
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
                  {selectedOpen.length ? (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm">
                        {selectedOpen.length} selected
                      </span>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setBulkResults([])
                          setBulkOpen(true)
                        }}
                      >
                        <Trash2 data-icon="inline-start" />
                        Cancel selected
                      </Button>
                    </div>
                  ) : null}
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
                              tabIndex={-1}
                              data-state={
                                selectedId === order.id ? "selected" : undefined
                              }
                            >
                              <TableCell>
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
                                <Button
                                  variant="link"
                                  onClick={() => choose(order)}
                                >
                                  {company(order)}
                                </Button>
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
                                        onClick={() => choose(order)}
                                      >
                                        <ReceiptText />
                                        Details
                                      </DropdownMenuItem>
                                    </DropdownMenuGroup>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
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
              <Button
                id="orders-view-link"
                className="self-start"
                variant="link"
                onClick={() =>
                  update((next) => {
                    next.set("view", "all")
                    next.delete("order")
                  })
                }
              >
                All Orders
                <ChevronRight data-icon="inline-end" />
              </Button>
            </div>
            {wide ? (
              <aside
                className="sticky top-6 min-w-0"
                aria-label="Order workspace"
              >
                {panel ?? (
                  <Card className="min-h-[480px]">
                    <CardHeader>
                      <CardTitle>Order Workspace</CardTitle>
                      <CardDescription>
                        Review and manage your paper orders.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-1 items-center">
                      <OrdersEmpty
                        title={
                          selectedId
                            ? "Order unavailable"
                            : "Select an order to get started"
                        }
                        description={
                          selectedId
                            ? "This order could not be found on your account."
                            : "View details, adjust a limit, or manage execution."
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
                ?.querySelector<HTMLButtonElement>("button") ??
              document.getElementById("orders-view-link")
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

function Side({ side }: { side: "buy" | "sell" }) {
  return (
    <span className={side === "buy" ? "text-positive" : "text-negative"}>
      {side === "buy" ? "Buy" : "Sell"}
    </span>
  )
}
function OrderStatus({ order }: { order: OrderRow }) {
  return (
    <Badge variant="secondary">
      <span
        aria-hidden="true"
        className={cn(
          "size-2 rounded-full",
          order.status === "filled"
            ? "bg-positive"
            : order.status === "rejected"
              ? "bg-negative"
              : "bg-muted-foreground"
        )}
      />
      {statusLabel[order.status]}
    </Badge>
  )
}
function MarketPrice({ instrumentKey }: { instrumentKey: string }) {
  const { quotes } = useStox()
  return (
    <span className="tabular-nums">
      {money(quotes[instrumentKey]?.price ?? null)}
    </span>
  )
}
function OrdersEmpty({
  title,
  description,
  pointer,
}: {
  title: string
  description: string
  pointer?: boolean
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {pointer ? (
            <MousePointer2 aria-hidden="true" />
          ) : (
            <ReceiptText aria-hidden="true" />
          )}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {!pointer ? (
        <EmptyContent>
          <LinkButton href="/" outline>
            Explore stocks
          </LinkButton>
        </EmptyContent>
      ) : null}
    </Empty>
  )
}

function OrderPanel({
  order,
  mode,
  setMode,
  onBusy,
  onClose,
}: {
  order: OrderRow
  mode: Mode
  setMode: (mode: Mode) => void
  onBusy: (busy: boolean) => void
  onClose: () => void
}) {
  const { instruments, convertToMarket, cancelOrder, notify } = useStox()
  const [pending, setPending] = useState(false),
    [error, setError] = useState("")
  const [version] = useState(order.orderVersion ?? 0)
  const requestId = useRef<string | null>(null)
  const instrument = instruments[order.key]
  const name = instrument ? displayName(instrument.name) : order.key
  const changed =
    order.status !== "open" || (order.orderVersion ?? 0) !== version
  const actionable = order.status === "open"
  async function confirm() {
    if (pending || changed) return
    setPending(true)
    onBusy(true)
    setError("")
    try {
      if (mode === "market") {
        requestId.current ??= crypto.randomUUID()
        await convertToMarket({
          id: order.id,
          requestId: requestId.current,
          expectedVersion: version,
        })
      } else await cancelOrder(order.id)
      setMode("details")
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update this order. Retry."
      )
    } finally {
      setPending(false)
      onBusy(false)
    }
  }
  return (
    <Card data-order-panel className="min-w-0 border-0 shadow-none xl:border">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-2">
            <Badge variant="secondary">
              <Side side={order.side} /> · Paper {order.orderType}
            </Badge>
            <CardTitle className="break-words">{name}</CardTitle>
            <CardDescription>
              {instrument?.exchange ?? "Exchange unavailable"} ·{" "}
              {order.quantity} shares
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            disabled={pending}
            aria-label="Close order details"
          >
            <X />
          </Button>
        </div>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-5 pt-5">
        {mode === "modify" && actionable ? (
          <>
            <h3 className="font-semibold">Modify {order.side} order</h3>
            <ModifyForm
              order={order}
              complete={() => setMode("details")}
              onPending={(value) => {
                setPending(value)
                onBusy(value)
              }}
            />
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => setMode("details")}
            >
              Back to details
            </Button>
          </>
        ) : mode === "cancel" || mode === "market" ? (
          <>
            <h3 className="font-semibold">
              {mode === "cancel" ? "Cancel" : "Execute"} {order.side} order
              {mode === "market" ? " at market" : ""}
            </h3>
            <p className="text-sm text-muted-foreground">
              {mode === "market"
                ? `Convert this limit order for ${order.quantity} shares to a paper market ${order.side}. The execution price may differ from the displayed quote.`
                : `Cancel your paper ${order.side} of ${order.quantity} shares of ${name}. Its reservation will be released after confirmation.`}
            </p>
            {mode === "market" ? (
              <Alert>
                <AlertTitle>Fresh market price required</AlertTitle>
                <AlertDescription>
                  Execution requires an open regular session. If it fails, your
                  limit order stays active.
                </AlertDescription>
              </Alert>
            ) : null}
            {changed ? (
              <p role="status">
                This order changed or is no longer open. Return to details to
                review it.
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button
              disabled={pending || changed}
              onClick={() => void confirm()}
            >
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {pending
                ? "Submitting…"
                : mode === "market"
                  ? `Confirm ${order.side} at market`
                  : "Confirm cancel"}
            </Button>
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => setMode("details")}
            >
              Back to details
            </Button>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Order Details</h3>
              <OrderStatus order={order} />
            </div>
            <dl className="order-facts grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-4 text-sm">
              <dt>Order price</dt>
              <dd>
                {order.orderType === "market"
                  ? "At market"
                  : money(
                      order.limitPricePaise == null
                        ? null
                        : order.limitPricePaise / 100
                    )}
              </dd>
              <dt>Average price</dt>
              <dd>
                {money(
                  order.pricePaise == null ? null : order.pricePaise / 100
                )}
              </dd>
              <dt>Market price</dt>
              <dd>
                <MarketPrice instrumentKey={order.key} />
              </dd>
              <dt>Filled / Total</dt>
              <dd>
                {order.status === "filled" ? order.quantity : 0} /{" "}
                {order.quantity}
              </dd>
              <dt>Validity</dt>
              <dd>
                {order.orderType === "limit"
                  ? "Until cancelled"
                  : "Immediate execution"}
              </dd>
              <dt>Order value</dt>
              <dd>
                {money(
                  order.pricePaise != null
                    ? (order.quantity * order.pricePaise) / 100
                    : order.limitPricePaise != null
                      ? (order.quantity * order.limitPricePaise) / 100
                      : null
                )}
              </dd>
              <dt>Reservation</dt>
              <dd>
                {actionable
                  ? order.side === "buy"
                    ? money(
                        (order.quantity * (order.limitPricePaise ?? 0)) / 100
                      )
                    : `${order.quantity} shares`
                  : "Released"}
              </dd>
            </dl>
            <Separator />
            <div className="flex flex-col gap-4">
              <h3 className="font-semibold">Order Status</h3>
              <div className="flex items-start gap-3">
                <Check
                  aria-hidden="true"
                  className="mt-0.5 size-4 text-positive"
                />
                <div>
                  <p className="text-sm font-medium">Order placed</p>
                  <p className="text-xs text-muted-foreground">
                    {stamp(order.createdAt)}
                  </p>
                </div>
              </div>
              {order.updatedAt !== order.createdAt ||
              order.status !== "open" ? (
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-1 size-2 rounded-full bg-muted-foreground"
                  />
                  <div>
                    <p className="text-sm font-medium">
                      {order.status === "open"
                        ? "Order updated"
                        : statusLabel[order.status]}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {stamp(order.updatedAt)}
                    </p>
                  </div>
                </div>
              ) : null}
              {order.reason ? (
                <Alert>
                  <AlertDescription>{order.reason}</AlertDescription>
                </Alert>
              ) : null}
            </div>
            <Separator />
            <div className="flex min-w-0 items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Order ID</p>
                <p className="font-mono text-xs break-all">{order.id}</p>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Copy order ID"
                onClick={() => {
                  void navigator.clipboard.writeText(order.id).then(
                    () => notify("Order ID copied."),
                    () => notify("Could not copy order ID.")
                  )
                }}
              >
                <Copy />
              </Button>
            </div>
            <Collapsible>
              <CollapsibleTrigger
                render={
                  <Button
                    variant="outline"
                    className="w-full justify-between"
                  />
                }
              >
                List of Trades
                <ChevronDown data-icon="inline-end" />
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-3">
                {order.trade ? (
                  <div className="flex flex-col gap-2 text-sm">
                    <p>
                      {order.trade.quantity} shares at{" "}
                      {money(order.trade.pricePaise / 100)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {stamp(order.trade.createdAt)}
                    </p>
                    <Link
                      className="underline underline-offset-4"
                      href={stockUrl({ key: order.key })}
                    >
                      View {instrument?.symbol ?? "stock"}
                    </Link>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No executed trades for this order.
                  </p>
                )}
              </CollapsibleContent>
            </Collapsible>
          </>
        )}
      </CardContent>
      {mode === "details" && actionable ? (
        <CardFooter className="flex flex-col gap-2">
          <Button className="w-full" onClick={() => setMode("modify")}>
            Modify Order
          </Button>
          <Button
            className="w-full"
            variant="outline"
            onClick={() => setMode("market")}
          >
            {order.side === "buy" ? "Buy" : "Sell"} at Market
          </Button>
          <Button
            className="w-full"
            variant="ghost"
            onClick={() => setMode("cancel")}
          >
            Cancel Order
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  )
}
