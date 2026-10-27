"use client"
import { useRef, useState } from "react"
import Link from "next/link"
import {
  Check,
  ChevronDown,
  Copy,
  MousePointer2,
  ReceiptText,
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
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { money } from "@/lib/stox/domain"
import { stockUrl } from "@/lib/stox/catalogue"
import { displayName } from "@/lib/stox/format"
import type { OrderRow } from "@/lib/stox/orders"
import { useStox } from "./provider"
import { LinkButton, stamp } from "./ui-patterns"
import { ModifyForm } from "./modify-order"
export type OrderMode = "details" | "modify" | "cancel" | "market"
const statusLabel = {
  open: "Open",
  filled: "Successful",
  cancelled: "Cancelled",
  rejected: "Failed",
}
export function Side({ side }: { side: "buy" | "sell" }) {
  return (
    <span className={side === "buy" ? "text-positive" : "text-negative"}>
      {side === "buy" ? "Buy" : "Sell"}
    </span>
  )
}
export function OrderStatus({ order }: { order: OrderRow }) {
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
export function MarketPrice({ instrumentKey }: { instrumentKey: string }) {
  const { quotes } = useStox()
  return (
    <span className="tabular-nums">
      {money(quotes[instrumentKey]?.price ?? null)}
    </span>
  )
}
export function OrdersEmpty({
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

export function OrderPanel({
  order,
  mode,
  setMode,
  onBusy,
  onClose,
}: {
  order: OrderRow
  mode: OrderMode
  setMode: (mode: OrderMode) => void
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
