"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Check, ChevronDown, Copy } from "lucide-react"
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
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Separator } from "@/components/ui/separator"
import { useMarketKeys, useStox } from "./provider"
import { AccountGate, LinkButton, stamp } from "./ui-patterns"
import {
  Side,
  MarketPrice,
  OrderStatus,
  OrderPanel,
  type OrderMode,
} from "./order-components"
import { orderRows, type OrderRow } from "@/lib/stox/orders"
import { readOrdersReturn } from "@/lib/stox/orders-routing"
import { money } from "@/lib/stox/domain"
import { displayName } from "@/lib/stox/format"
import { stockUrl } from "@/lib/stox/catalogue"

export default function OrderDetailsPage({ orderId }: { orderId: string }) {
  const { user } = useStox()
  return <Details key={`${user?.id ?? "guest"}-${orderId}`} orderId={orderId} />
}
function Details({ orderId }: { orderId: string }) {
  const { account, instruments, user, notify } = useStox()
  const orders = useMemo(() => (account ? orderRows(account) : []), [account])
  const order = orders.find((row) => row.id === orderId)
  const [mode, setMode] = useState<OrderMode | null>(null)
  const [busy, setBusy] = useState(false)
  const [returnUrl] = useState(() => {
    const saved =
      typeof window !== "undefined" && user
        ? readOrdersReturn(sessionStorage, user.id)
        : null
    return saved?.orderId === orderId ? saved.url : "/activity/all"
  })
  useMarketKeys(order ? [order.key] : [])
  const name =
    order && instruments[order.key]
      ? displayName(instruments[order.key].name)
      : order?.key
  function changeMode(value: OrderMode) {
    setMode(value === "details" ? null : value)
  }
  return (
    <div className="order-details-page flex min-w-0 flex-col gap-6">
      <Link href={returnUrl} className="orders-back-link">
        <ArrowLeft aria-hidden="true" className="size-4" />
        Back to orders
      </Link>
      <AccountGate layout="orders">
        {order ? (
          <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
            <section
              className="flex min-w-0 flex-col gap-5"
              aria-labelledby="order-summary-heading"
            >
              <h1 id="order-summary-heading" className="text-xl font-semibold">
                Order Details
              </h1>
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex min-w-0 flex-col gap-3">
                      <Badge variant="secondary">
                        <Side side={order.side} />
                      </Badge>
                      <CardTitle className="text-2xl break-words">
                        {name}
                      </CardTitle>
                      <CardDescription>
                        {instruments[order.key]?.exchange ??
                          "Exchange unavailable"}{" "}
                        · Paper trading
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <span className="text-xs text-muted-foreground">Qty</span>
                      <span className="text-3xl font-semibold tabular-nums">
                        {order.quantity}
                      </span>
                    </div>
                  </div>
                </CardHeader>
                <Separator />
                <CardContent className="pt-6">
                  <dl className="order-detail-facts grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    <FactGroup
                      items={[
                        [
                          "Order",
                          order.orderType === "market" ? "Market" : "Limit",
                        ],
                        ["Side", <Side key="side" side={order.side} />],
                        [
                          "Filled / Total",
                          `${order.status === "filled" ? order.quantity : 0} / ${order.quantity}`,
                        ],
                      ]}
                    />
                    <FactGroup
                      items={[
                        [
                          "Order price",
                          order.orderType === "market"
                            ? "At market"
                            : money(
                                order.limitPricePaise == null
                                  ? null
                                  : order.limitPricePaise / 100
                              ),
                        ],
                        [
                          "Avg. price",
                          money(
                            order.pricePaise == null
                              ? null
                              : order.pricePaise / 100
                          ),
                        ],
                        [
                          "Mkt price",
                          <MarketPrice key="price" instrumentKey={order.key} />,
                        ],
                      ]}
                    />
                    <FactGroup
                      items={[
                        ["Exchange", instruments[order.key]?.exchange ?? "—"],
                        [
                          "Validity",
                          order.orderType === "limit"
                            ? "Until cancelled"
                            : "Immediate",
                        ],
                        [
                          "Reservation",
                          order.status !== "open"
                            ? "Released"
                            : order.side === "sell"
                              ? `${order.quantity} shares`
                              : money(
                                  order.limitPricePaise == null
                                    ? null
                                    : (order.quantity * order.limitPricePaise) /
                                        100
                                ),
                        ],
                      ]}
                    />
                  </dl>
                </CardContent>
                <Separator />
                <CardFooter className="flex flex-wrap justify-between gap-3 text-sm">
                  <span>{stamp(order.createdAt)}</span>
                  <span className="tabular-nums">
                    Order value{" "}
                    {money(
                      order.pricePaise != null
                        ? (order.quantity * order.pricePaise) / 100
                        : order.limitPricePaise != null
                          ? (order.quantity * order.limitPricePaise) / 100
                          : null
                    )}
                  </span>
                </CardFooter>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>List of Trades</CardTitle>
                </CardHeader>
                <CardContent>
                  <Collapsible>
                    <CollapsibleTrigger
                      render={
                        <Button
                          variant="outline"
                          className="w-full justify-between"
                        />
                      }
                    >
                      View executed trades
                      <ChevronDown data-icon="inline-end" />
                    </CollapsibleTrigger>
                    <CollapsibleContent className="pt-4">
                      {order.trade ? (
                        <div className="flex flex-col gap-2 text-sm">
                          <p className="tabular-nums">
                            {order.trade.quantity} shares at{" "}
                            {money(order.trade.pricePaise / 100)}
                          </p>
                          <p className="text-muted-foreground">
                            {stamp(order.trade.createdAt)}
                          </p>
                          <Link
                            className="underline underline-offset-4"
                            href={stockUrl({ key: order.key })}
                          >
                            View {instruments[order.key]?.symbol ?? "stock"}
                          </Link>
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          No executed trades for this order.
                        </p>
                      )}
                    </CollapsibleContent>
                  </Collapsible>
                </CardContent>
              </Card>
            </section>
            <section
              className="flex min-w-0 flex-col gap-5"
              aria-labelledby="order-status-heading"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="order-status-heading" className="text-xl font-semibold">
                  Order Status
                </h2>
                <OrderStatus order={order} />
              </div>
              <Card>
                <CardHeader className="sr-only">
                  <CardTitle>Order timeline</CardTitle>
                  <CardDescription>
                    Persisted paper order events and timestamps.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-6">
                  <ol className="order-timeline flex flex-col gap-7">
                    <li className="relative flex items-start gap-3">
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 size-5 shrink-0 text-positive"
                      />
                      <div className="flex min-w-0 flex-col gap-3">
                        <p className="font-medium">Order placed</p>
                        <p className="text-sm text-muted-foreground">
                          {stamp(order.createdAt)}
                        </p>
                        <div className="flex min-w-0 items-start gap-2">
                          <p className="min-w-0 text-xs break-all">
                            Order ID:{" "}
                            <span className="font-mono">{order.id}</span>
                          </p>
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
                      </div>
                    </li>
                    {order.status !== "open" ||
                    order.updatedAt !== order.createdAt ? (
                      <TerminalEvent order={order} />
                    ) : null}
                  </ol>
                  {order.reason ? (
                    <Alert className="mt-5">
                      <AlertDescription>{order.reason}</AlertDescription>
                    </Alert>
                  ) : null}
                </CardContent>
              </Card>
              {order.status === "open" ? (
                <div className="flex flex-col gap-2">
                  <Button
                    id="order-modify-action"
                    disabled={busy}
                    onClick={() => setMode("modify")}
                  >
                    Modify Order
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => setMode("market")}
                  >
                    {order.side === "buy" ? "Buy" : "Sell"} at Market
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => setMode("cancel")}
                  >
                    Cancel Order
                  </Button>
                </div>
              ) : null}
            </section>
          </div>
        ) : (
          <>
            <h1 className="text-xl font-semibold">Order Details</h1>
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Order unavailable</EmptyTitle>
                <EmptyDescription>
                  This order could not be found on your account.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <LinkButton href="/activity/all" outline>
                  View all orders
                </LinkButton>
              </EmptyContent>
            </Empty>
          </>
        )}
        <Sheet
          open={mode !== null}
          onOpenChange={(value) => {
            if (!value && !busy) setMode(null)
          }}
        >
          <SheetContent
            className="overflow-y-auto overscroll-contain data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
            showCloseButton={!busy}
            finalFocus={() =>
              document.getElementById("order-modify-action") ??
              document.querySelector<HTMLAnchorElement>(".orders-back-link")
            }
          >
            <SheetHeader>
              <SheetTitle>Manage order</SheetTitle>
              <SheetDescription>
                Changes use virtual cash and server-confirmed execution.
              </SheetDescription>
            </SheetHeader>
            {order && mode ? (
              <OrderPanel
                key={`${order.id}-${mode}`}
                order={order}
                mode={mode}
                setMode={changeMode}
                onBusy={setBusy}
                onClose={() => {
                  if (!busy) setMode(null)
                }}
              />
            ) : null}
          </SheetContent>
        </Sheet>
      </AccountGate>
    </div>
  )
}
function FactGroup({ items }: { items: Array<[string, React.ReactNode]> }) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {items.map(([label, value]) => (
        <div
          key={label}
          className="flex min-w-0 items-start justify-between gap-3 text-sm"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 text-right font-medium break-words tabular-nums">
            {value}
          </dd>
        </div>
      ))}
    </div>
  )
}
function TerminalEvent({ order }: { order: OrderRow }) {
  const label = {
    open: "Order updated",
    filled: "Order executed",
    cancelled: "Order cancelled",
    rejected: "Order rejected",
  }[order.status]
  return (
    <li className="relative flex items-start gap-3">
      <span
        aria-hidden="true"
        className="mt-1.5 size-3 shrink-0 rounded-full bg-muted-foreground"
      />
      <div className="flex flex-col gap-3">
        <p className="font-medium">{label}</p>
        <p className="text-sm text-muted-foreground">
          {stamp(order.updatedAt)}
        </p>
      </div>
    </li>
  )
}
