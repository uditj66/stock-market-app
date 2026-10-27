"use client"

import { useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useIsMobile } from "@/hooks/use-mobile"
import type { Instrument } from "@/lib/stox/catalogue"
import { money } from "@/lib/stox/domain"
import { isCurrentQuote } from "@/lib/stox/quote-freshness"
import { useStox } from "./provider"
import { LinkButton, number, useClock } from "./ui-patterns"

type Side = "buy" | "sell"

export function OrderEntry({ instrument: i }: { instrument: Instrument }) {
  const mobile = useIsMobile()
  const [side, setSide] = useState<Side>("buy")
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const form = (
    <OrderForm
      instrument={i}
      side={side}
      setSide={setSide}
      onPending={setBusy}
      onComplete={() => setOpen(false)}
    />
  )
  return (
    <>
      {!mobile && (
        <aside className="stock-order-rail" aria-label="Paper order panel">
          <Card>
            <CardHeader>
              <CardTitle>Paper order</CardTitle>
            </CardHeader>
            <CardContent>{form}</CardContent>
          </Card>
        </aside>
      )}
      <div className="stock-mobile-actions" aria-label="Stock order actions">
        <Button
          variant="buy"
          data-side="buy"
          disabled={
            i.kind === "reit" || i.status !== "active" || i.lotSize !== 1
          }
          onClick={() => {
            setSide("buy")
            setOpen(true)
          }}
        >
          Buy
        </Button>
        <Button
          variant="sell"
          data-side="sell"
          disabled={
            i.kind === "reit" || i.status === "suspended" || i.lotSize !== 1
          }
          onClick={() => {
            setSide("sell")
            setOpen(true)
          }}
        >
          Sell
        </Button>
      </div>
      {mobile && (
        <Sheet
          open={open}
          onOpenChange={(value) => {
            if (!busy) setOpen(value)
          }}
        >
          <SheetContent
            side="bottom"
            className="stock-order-sheet"
            showCloseButton={!busy}
            finalFocus={() =>
              document.querySelector<HTMLElement>(
                `.stock-mobile-actions [data-side="${side}"]`
              )
            }
          >
            <div className="sheet-handle" aria-hidden="true" />
            <SheetHeader>
              <SheetTitle>
                {side === "buy" ? "Buy" : "Sell"} {i.symbol}
              </SheetTitle>
              <SheetDescription>
                {i.exchange} listing. Orders use virtual cash.
              </SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-4">{form}</div>
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}

export function OrderForm({
  instrument: i,
  side,
  setSide,
  onPending,
  onComplete,
}: {
  instrument: Instrument
  side: Side
  setSide: (side: Side) => void
  onPending: (value: boolean) => void
  onComplete: () => void
}) {
  const { account, trade, quotes, sessions } = useStox()
  const now = useClock()
  const q = quotes[i.key]
  const fieldId = useId()
  const [quantity, setQuantity] = useState("1")
  const [orderType, setOrderType] = useState<"market" | "limit">("market")
  const [limitPrice, setLimitPrice] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const requestId = useRef<string | null>(null)
  const qty = Number(quantity)
  const invalid = !Number.isSafeInteger(qty) || qty < 1 || qty > 100000
  const owned = account?.holdings.find((h) => h.key === i.key)?.quantity ?? 0
  const reservedShares =
    account?.holdings.find((h) => h.key === i.key)?.reservedQuantity ?? 0
  const availableCash = account?.availableCashPaise ?? account?.cashPaise ?? 0
  const limitPricePaise = Math.round(Number(limitPrice) * 100)
  const invalidPrice =
    orderType === "limit" &&
    (!/^\d+(\.\d{1,2})?$/.test(limitPrice) ||
      !Number.isSafeInteger(limitPricePaise) ||
      limitPricePaise < 1 ||
      limitPricePaise > 1000000000)
  const estimate =
    !invalid && !invalidPrice && (orderType === "limit" || q?.price != null)
      ? (orderType === "limit" ? limitPricePaise : Math.round(q.price! * 100)) *
        qty
      : null
  const reason = invalid
    ? "Enter a whole number between 1 and 1,00,000."
    : invalidPrice
      ? "Enter a limit price from ₹0.01 to ₹1,00,00,000, with at most two decimal places."
      : i.kind === "reit" ||
          i.lotSize !== 1 ||
          i.status === "suspended" ||
          (side === "buy" && i.status !== "active")
        ? "This listing is unavailable for this paper order."
        : side === "sell" && qty > owned - reservedShares
          ? "Not enough available shares. Open sell orders reserve shares."
          : side === "buy" &&
              estimate != null &&
              account &&
              estimate > availableCash
            ? "Not enough virtual cash. Reduce the quantity."
            : orderType === "market" &&
                sessions[i.exchange]?.status !== "NORMAL_OPEN"
              ? `The regular ${i.exchange} session is closed or unavailable.`
              : orderType === "market" && !isCurrentQuote(q, now)
                ? "Waiting for a current, verifiable quote."
                : ""
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (reason || pending || !account) return
    requestId.current ??= crypto.randomUUID()
    setPending(true)
    onPending(true)
    setError("")
    try {
      await trade(i.key, side, qty, requestId.current, {
        orderType,
        ...(orderType === "limit" ? { limitPricePaise } : {}),
      })
      requestId.current = null
      setQuantity("1")
      onComplete()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Order failed. Try again.")
    } finally {
      setPending(false)
      onPending(false)
    }
  }
  if (!account)
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Sign in to place a paper order.
        </p>
        <LinkButton href="/auth">Sign in</LinkButton>
      </div>
    )
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <ToggleGroup
        aria-label="Order side"
        value={[side]}
        className="order-side"
        disabled={pending}
        onValueChange={(values) => {
          if (values[0]) {
            setSide(values[0] as Side)
            requestId.current = null
            setError("")
          }
        }}
      >
        <ToggleGroupItem value="buy" data-side="buy">
          Buy
        </ToggleGroupItem>
        <ToggleGroupItem value="sell" data-side="sell">
          Sell
        </ToggleGroupItem>
      </ToggleGroup>
      <FieldGroup>
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={`${fieldId}-quantity`}>Quantity</FieldLabel>
          <Input
            id={`${fieldId}-quantity`}
            name="quantity"
            type="number"
            inputMode="numeric"
            autoComplete="off"
            min="1"
            max="100000"
            step="1"
            required
            disabled={pending}
            aria-invalid={invalid}
            aria-describedby={`${fieldId}-validation`}
            value={quantity}
            onChange={(event) => {
              setQuantity(event.target.value)
              requestId.current = null
              setError("")
            }}
          />
          {side === "sell" && (
            <FieldDescription>
              {number(owned - reservedShares)} available ·{" "}
              {number(reservedShares)} reserved on {i.exchange}
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel>Price</FieldLabel>
          <ToggleGroup
            aria-label="Order price type"
            value={[orderType]}
            disabled={pending}
            onValueChange={(values) => {
              if (!values[0]) return
              setOrderType(values[0] as "market" | "limit")
              if (!limitPrice && q?.price != null)
                setLimitPrice(q.price.toFixed(2))
              requestId.current = null
              setError("")
            }}
          >
            <ToggleGroupItem value="market">Market</ToggleGroupItem>
            <ToggleGroupItem value="limit">Limit</ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>
            {orderType === "limit"
              ? "Stays open until filled or cancelled. Buys fill at your limit or lower; sells at your limit or higher."
              : "Executes at the latest verified server price, which may change."}
          </FieldDescription>
        </Field>
        {orderType === "limit" && (
          <Field data-invalid={invalidPrice}>
            <FieldLabel htmlFor={`${fieldId}-limit`}>
              Limit price (₹)
            </FieldLabel>
            <Input
              id={`${fieldId}-limit`}
              name="limitPrice"
              inputMode="decimal"
              autoComplete="off"
              required
              disabled={pending}
              value={limitPrice}
              aria-invalid={invalidPrice}
              aria-describedby={`${fieldId}-validation`}
              onChange={(event) => {
                setLimitPrice(event.target.value)
                requestId.current = null
                setError("")
              }}
            />
          </Field>
        )}
      </FieldGroup>
      <dl className="order-estimate grid grid-cols-2 gap-2 text-sm tabular-nums">
        <dt className="text-muted-foreground">
          {side === "buy" ? "Approx. required" : "Approx. proceeds"}
        </dt>
        <dd className="text-right">
          {money(estimate == null ? null : estimate / 100)}
        </dd>
        <dt className="text-muted-foreground">Available</dt>
        <dd className="text-right">{money(availableCash / 100)}</dd>
        <dt className="text-muted-foreground">Reserved cash</dt>
        <dd className="text-right">
          {money((account.reservedCashPaise ?? 0) / 100)}
        </dd>
      </dl>
      <p
        id={`${fieldId}-validation`}
        role="status"
        className="text-xs text-muted-foreground"
      >
        {reason ||
          (orderType === "limit"
            ? sessions[i.exchange]?.status !== "NORMAL_OPEN"
              ? "Waiting for market session. Your limit order can be placed now; cash or shares will be reserved."
              : !isCurrentQuote(q, now)
                ? "Waiting for fresh market data. Your limit order can be placed now."
                : "Cash or shares are reserved while the limit order is open."
            : "The execution price may change.")}
      </p>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        variant={side === "sell" ? "sell" : "buy"}
        disabled={pending || !!reason}
      >
        {pending && <Spinner data-icon="inline-start" />}
        {pending ? "Submitting…" : `Place ${side} order`}
      </Button>
      <p className="text-xs text-muted-foreground">
        Paper trading · Limit orders can be placed anytime and execute during
        market hours
      </p>
    </form>
  )
}
