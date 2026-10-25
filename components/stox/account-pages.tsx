"use client"
import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ModifyOrder } from "./modify-order"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { stockUrl } from "@/lib/stox/catalogue"
import { money } from "@/lib/stox/domain"
import { displayName } from "@/lib/stox/format"
import Link from "next/link"
import { useMarketKeys, useStox } from "./provider"
import {
  AccountGate,
  Blank,
  Heading,
  Metric,
  LinkButton,
  stamp,
  useClock,
} from "./ui-patterns"

export { WatchlistPage } from "./watchlist-page"

export { PortfolioPage } from "./portfolio-page"

export function ActivityPage() {
  const { account, instruments, cancelOrder } = useStox()
  const [cancelling, setCancelling] = useState<Set<string>>(new Set())
  const [error, setError] = useState("")
  const now = useClock()
  const execution = account?.execution
  const selectedOrder = useSearchParams().get("order")
  useEffect(() => {
    if (!selectedOrder) return
    const row = document.getElementById(`order-${selectedOrder}`)
    if (row) {
      row.focus({ preventScroll: true })
      row.scrollIntoView({ block: "center" })
    }
  }, [selectedOrder, account?.revision])
  async function cancel(id: string) {
    if (cancelling.has(id)) return
    setCancelling((prev) => new Set(prev).add(id))
    setError("")
    try {
      await cancelOrder(id)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Cancellation failed. Retry."
      )
    } finally {
      setCancelling((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }
  useMarketKeys([])
  return (
    <div className="orders-page flex min-w-0 flex-col gap-6">
      <Heading
        title="Orders"
        description="Open limit orders and completed paper trades. Limits remain active until filled or cancelled."
      />
      <AccountGate layout="orders">
        {account?.orders?.some((o) => o.status === "open") && (
          <p role="status" className="text-sm text-muted-foreground">
            {!execution || now - execution.lastDiscovery > 15000
              ? "Order matching service unavailable. Orders remain open and reserved until fresh matching resumes."
              : execution.state === "degraded"
                ? "Order matching is degraded. Fresh provider quotes are required; fills may be delayed."
                : execution.state === "market_closed"
                  ? "Exchange session closed. Open limits resume during the next verified regular session."
                  : "Monitoring fresh market quotes. Open limits remain active until filled or cancelled."}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!!account?.orders?.some((o) => o.status !== "filled") && (
          <div
            className="orders-table-scroll"
            role="region"
            aria-label="Pending and closed limit orders"
            tabIndex={0}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Listing</TableHead>
                  <TableHead>Order</TableHead>
                  <TableHead>Shares</TableHead>
                  <TableHead>Limit</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.orders
                  .filter((o) => o.status !== "filled")
                  .map((o) => (
                    <TableRow
                      key={o.id}
                      id={`order-${o.id}`}
                      tabIndex={-1}
                      data-state={
                        selectedOrder === o.id ? "selected" : undefined
                      }
                    >
                      <TableCell>
                        <Link href={stockUrl({ key: o.key })}>
                          {instruments[o.key]?.symbol ?? o.key}
                        </Link>
                      </TableCell>
                      <TableCell>Limit {o.side}</TableCell>
                      <TableCell>{o.quantity}</TableCell>
                      <TableCell>
                        {money(
                          o.limitPricePaise == null
                            ? null
                            : o.limitPricePaise / 100
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{o.status}</Badge>
                        {o.reason && (
                          <p className="text-xs text-muted-foreground">
                            {o.reason}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        {o.status === "open" && (
                          <div className="flex flex-wrap gap-2">
                            <ModifyOrder
                              order={o}
                              symbol={instruments[o.key]?.symbol ?? o.key}
                              disabled={cancelling.has(o.id)}
                            />
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={cancelling.has(o.id)}
                              onClick={() => void cancel(o.id)}
                              aria-label={`Cancel ${instruments[o.key]?.symbol ?? o.key} ${o.side} order`}
                            >
                              {cancelling.has(o.id) ? "Cancelling…" : "Cancel"}
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </div>
        )}
        {account && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Metric
              label="Completed trades"
              value={account.trades.length.toLocaleString("en-IN")}
              description="Every completed paper trade on this account."
            />
            <Metric
              label="Paper buys"
              value={account.trades
                .filter((t) => t.side === "buy")
                .length.toLocaleString("en-IN")}
              description="Completed purchases using virtual cash."
            />
            <Metric
              label="Paper sells"
              value={account.trades
                .filter((t) => t.side === "sell")
                .length.toLocaleString("en-IN")}
              description="Completed sales of your paper holdings."
            />
          </div>
        )}
        {account?.trades.length ? (
          <div
            className="orders-table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Completed paper orders"
          >
            <Table data-density="airy">
              <TableHeader>
                <TableRow>
                  <TableHead>Listing</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="hidden sm:table-cell">
                    Executed (IST)
                  </TableHead>
                  <TableHead className="text-right tabular-nums">
                    Shares
                  </TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.trades.map((t) => (
                  <TableRow
                    key={t.id}
                    id={`order-${t.id}`}
                    tabIndex={-1}
                    data-state={selectedOrder === t.id ? "selected" : undefined}
                  >
                    <TableCell>
                      <Link
                        className="block truncate font-medium"
                        title={
                          instruments[t.key]
                            ? displayName(instruments[t.key].name)
                            : t.key
                        }
                        href={stockUrl({ key: t.key })}
                      >
                        {instruments[t.key]
                          ? displayName(instruments[t.key].name)
                          : t.key}
                        <span className="block text-xs text-muted-foreground">
                          {instruments[t.key]?.exchange}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">Paper {t.side}</Badge>
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
                      {stamp(t.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">{t.quantity}</TableCell>
                    <TableCell className="text-right">
                      {money(t.pricePaise / 100)}
                    </TableCell>
                    <TableCell className="text-right">
                      {money((t.quantity * t.pricePaise) / 100)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <Blank
            title="No trades yet"
            description="Your completed paper buys and sells will appear here."
            action={<LinkButton href="/">Explore stocks</LinkButton>}
          />
        )}
      </AccountGate>
    </div>
  )
}
