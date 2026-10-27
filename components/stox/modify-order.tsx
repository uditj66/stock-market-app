"use client"
import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useIsMobile } from "@/hooks/use-mobile"
import { money, type PaperOrder } from "@/lib/stox/domain"
import { useStox } from "./provider"

export function ModifyForm({
  order,
  complete,
  onPending,
}: {
  order: PaperOrder
  complete: () => void
  onPending: (pending: boolean) => void
}) {
  const { account, modifyOrder } = useStox()
  const [quantity, setQuantity] = useState(String(order.quantity)),
    [price, setPrice] = useState(
      order.limitPricePaise == null
        ? ""
        : (order.limitPricePaise / 100).toFixed(2)
    )
  const [pending, setPending] = useState(false),
    [error, setError] = useState("")
  const [version] = useState(order.orderVersion ?? 0),
    requestId = useRef<string | null>(null)
  const qty = Number(quantity),
    paise = Math.round(Number(price) * 100)
  const invalidQuantity = !Number.isSafeInteger(qty) || qty < 1 || qty > 100000
  const invalidPrice =
    !/^\d+(\.\d{1,2})?$/.test(price) || paise < 1 || paise > 1000000000
  const holding = account?.holdings.find((h) => h.key === order.key)
  const availableCash =
    (account?.availableCashPaise ?? account?.cashPaise ?? 0) +
    order.quantity * (order.limitPricePaise ?? 0)
  const availableShares =
    (holding?.quantity ?? 0) - (holding?.reservedQuantity ?? 0) + order.quantity
  const changed =
    (order.orderVersion ?? 0) !== version || order.status !== "open"
  const reason = changed
    ? "This order changed. Close and reopen Modify to review the latest values."
    : invalidQuantity
      ? "Enter a whole quantity from 1 to 1,00,000."
      : invalidPrice
        ? "Enter a positive limit price with at most two decimal places."
        : order.side === "buy" && qty * paise > availableCash
          ? "Insufficient available virtual cash."
          : order.side === "sell" && qty > availableShares
            ? "Insufficient available shares."
            : ""
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (reason || pending) return
    requestId.current ??= crypto.randomUUID()
    setPending(true)
    onPending(true)
    setError("")
    try {
      await modifyOrder(order.id, qty, paise, requestId.current, version)
      complete()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not modify this order. Retry."
      )
    } finally {
      setPending(false)
      onPending(false)
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <FieldGroup>
        <Field data-invalid={invalidQuantity}>
          <FieldLabel htmlFor={`edit-quantity-${order.id}`}>
            Quantity
          </FieldLabel>
          <Input
            id={`edit-quantity-${order.id}`}
            name="quantity"
            autoComplete="off"
            inputMode="numeric"
            value={quantity}
            disabled={pending}
            aria-invalid={invalidQuantity}
            aria-describedby={`edit-validation-${order.id}`}
            onChange={(e) => {
              setQuantity(e.target.value)
              requestId.current = null
              setError("")
            }}
          />
        </Field>
        <Field data-invalid={invalidPrice}>
          <FieldLabel htmlFor={`edit-price-${order.id}`}>
            Limit price (₹)
          </FieldLabel>
          <Input
            id={`edit-price-${order.id}`}
            name="limitPrice"
            autoComplete="off"
            inputMode="decimal"
            value={price}
            disabled={pending}
            aria-invalid={invalidPrice}
            aria-describedby={`edit-validation-${order.id}`}
            onChange={(e) => {
              setPrice(e.target.value)
              requestId.current = null
              setError("")
            }}
          />
          <FieldDescription>
            The stock, exchange, side, and order type stay fixed.
          </FieldDescription>
        </Field>
      </FieldGroup>
      <p className="text-sm tabular-nums">
        {order.side === "buy"
          ? `New cash reservation: ${money(invalidPrice || invalidQuantity ? null : (qty * paise) / 100)}`
          : `Shares reserved for this order: ${invalidQuantity ? "—" : qty}`}
      </p>
      <p
        id={`edit-validation-${order.id}`}
        role="status"
        className="text-xs text-muted-foreground"
      >
        {reason ||
          "Changes can be saved outside market hours. Execution still requires a fresh open-session quote."}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending || !!reason}>
        {pending && <Spinner data-icon="inline-start" />}
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  )
}
export function ModifyOrder({
  order,
  symbol,
  disabled,
}: {
  order: PaperOrder
  symbol: string
  disabled?: boolean
}) {
  const mobile = useIsMobile(),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false)
  const change = (value: boolean) => {
    if (!busy) setOpen(value)
  }
  const trigger = (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled}
      aria-label={`Modify ${symbol} ${order.side} order`}
    >
      Modify
    </Button>
  )
  const form = (
    <ModifyForm
      order={order}
      complete={() => setOpen(false)}
      onPending={setBusy}
    />
  )
  const finalFocus = () => document.getElementById(`order-${order.id}`)
  return mobile ? (
    <Sheet open={open} onOpenChange={change}>
      <SheetTrigger render={trigger} />
      <SheetContent
        side="bottom"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={!busy}
        finalFocus={finalFocus}
      >
        <SheetHeader>
          <SheetTitle>
            Modify {symbol} limit {order.side}
          </SheetTitle>
          <SheetDescription>
            Update price and quantity for this open paper order.
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-4">{form}</div>
      </SheetContent>
    </Sheet>
  ) : (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger render={trigger} />
      <DialogContent showCloseButton={!busy} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>
            Modify {symbol} limit {order.side}
          </DialogTitle>
          <DialogDescription>
            Update price and quantity for this open paper order.
          </DialogDescription>
        </DialogHeader>
        {form}
      </DialogContent>
    </Dialog>
  )
}
