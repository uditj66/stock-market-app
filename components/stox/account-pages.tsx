"use client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { stockUrl } from "@/lib/stox/catalogue"
import { analytics, money, percent } from "@/lib/stox/domain"
import { cn } from "@/lib/utils"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useMarketKeys, useStox } from "./provider"
import {
  AccountGate,
  Blank,
  Change,
  Heading,
  LinkButton,
  Metric,
  StockTable,
  stamp,
} from "./ui-patterns"

export const PriceChart = dynamic(
  () => import("./charts").then((module) => module.PriceChart),
  {
    loading: () => (
      <Skeleton
        role="status"
        aria-label="Loading portfolio chart"
        className="h-[280px] w-full"
      />
    ),
  }
)

export function WatchlistPage() {
  const { account, instruments } = useStox()
  useMarketKeys(account?.watchlist ?? [])
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Heading
          eyebrow="Ideas worth following"
          title="Your watchlist"
          description="Follow the exact exchange listings you care about, across the whole market."
        />
        <Badge variant="secondary">
          {account?.watchlist.length ?? 0} saved listings
        </Badge>
      </div>
      <AccountGate>
        {account?.watchlist.length ? (
          <StockTable
            list={(account?.watchlist ?? [])
              .map((key) => instruments[key])
              .filter(Boolean)}
          />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>A shortlist starts with one idea</CardTitle>
              <CardDescription>
                Save a stock from search, the screener, or a company’s research
                page.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Blank
                title="Your watchlist is ready"
                description="Follow companies you want to understand. Saved listings and their latest prices will appear here."
              />
            </CardContent>
          </Card>
        )}
        <div className="mt-5">
          <LinkButton href="/screener" outline>
            Discover more listings
          </LinkButton>
        </div>
      </AccountGate>
    </div>
  )
}

export function PortfolioPage() {
  const { account, quotes, instruments } = useStox(),
    a = account ? analytics(account, quotes) : null
  useMarketKeys(account?.holdings.map((h) => h.key) ?? [])
  const ranked =
    a?.rows
      .filter((h) => h.pnl != null && h.costPaise > 0)
      .sort((x, y) => y.pnl! / y.costPaise - x.pnl! / x.costPaise) ?? []
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap justify-between gap-3">
        <Heading
          eyebrow="See the bigger picture"
          title="Your portfolio"
          description="Real market prices. Virtual capital. A transparent view of your decisions."
        />
        <LinkButton href="/activity" outline>
          Trade history
        </LinkButton>
      </div>
      <AccountGate>
        {account && a && (
          <>
            {account.holdings.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Valued using quotes observed {stamp(a.valuationAt)}
                {!a.fresh
                  ? " · Some quotes are stale; this is not a current valuation."
                  : ""}
              </p>
            )}
            {!a.complete && (
              <Alert>
                <AlertTitle>Valuation is incomplete</AlertTitle>
                <AlertDescription>
                  Some current prices are unavailable. Missing prices are never
                  treated as zero.
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Metric
                label="Total portfolio value"
                value={money(a.total == null ? null : a.total / 100)}
                description="Holdings value plus available virtual cash."
              />
              <Metric
                label="Invested in holdings"
                value={money(a.invested / 100)}
                description="Remaining purchase cost of your current holdings."
              />
              <Metric
                label="Unrealised profit / loss"
                value={money(a.unrealised == null ? null : a.unrealised / 100)}
                positive={a.unrealised == null ? undefined : a.unrealised >= 0}
                description="Current holdings value minus remaining cost."
              />
              <Metric
                label="Realised profit / loss"
                value={money(a.realised / 100)}
                positive={a.realised >= 0}
                description="Completed sales minus weighted-average purchase cost."
              />
            </div>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <Card>
                <CardHeader>
                  <CardTitle>Recorded portfolio value</CardTitle>
                  <CardDescription>
                    {percent(a.returnPct)} return on initial{" "}
                    {money(account.initialPaise / 100)} · includes cash
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <PriceChart
                    points={account.snapshots}
                    label="Recorded portfolio value"
                  />
                </CardContent>
                <CardFooter>
                  <p className="text-[10px] text-muted-foreground">
                    Actual recorded valuations only, at most once every five
                    minutes. No simulated performance history.
                  </p>
                </CardFooter>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Allocation</CardTitle>
                  <CardDescription>
                    Current value, including cash.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  {a.total != null && a.total > 0 ? (
                    [
                      { name: "Cash", value: account.cashPaise },
                      ...a.rows.map((r) => ({
                        name: `${instruments[r.key]?.symbol ?? r.key} · ${instruments[r.key]?.exchange ?? ""}`,
                        value: r.marketValue ?? 0,
                      })),
                    ].map((r, n) => (
                      <div key={r.name}>
                        <p className="mb-2 flex justify-between gap-2 text-xs">
                          <span className="truncate">{r.name}</span>
                          <span>
                            {((r.value / a.total!) * 100).toFixed(1)}%
                          </span>
                        </p>
                        <div className="h-1.5 rounded-full bg-muted">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${(r.value / a.total!) * 100}%`,
                              background: `var(--color-chart-${(n % 5) + 1})`,
                            }}
                          />
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Allocation requires complete prices.
                    </p>
                  )}
                </CardContent>
                <CardFooter>
                  <span className="text-xs">
                    Virtual cash: {money(account.cashPaise / 100)}
                  </span>
                </CardFooter>
              </Card>
            </div>
            <section>
              <h2 className="section-heading mb-4">
                Your holdings ({a.rows.length})
              </h2>
              {a.rows.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Listing</TableHead>
                      <TableHead className="text-right">Shares</TableHead>
                      <TableHead className="text-right">Invested</TableHead>
                      <TableHead className="text-right">Value</TableHead>
                      <TableHead className="text-right">Return</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {a.rows.map((r) => {
                      const i = instruments[r.key]
                      return (
                        <TableRow key={r.key}>
                          <TableCell>
                            <Link
                              href={stockUrl({ key: r.key })}
                              className="block py-2 font-medium"
                            >
                              {i?.symbol ?? r.key}
                              <span className="mt-1 block text-[10px] text-muted-foreground">
                                {i?.exchange} ·{" "}
                                {i?.status ?? "Listing details unavailable"}
                              </span>
                            </Link>
                          </TableCell>
                          <TableCell className="text-right">
                            {r.quantity}
                          </TableCell>
                          <TableCell className="text-right">
                            {money(r.costPaise / 100)}
                          </TableCell>
                          <TableCell className="text-right">
                            {money(
                              r.marketValue == null ? null : r.marketValue / 100
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <span
                              className={cn(
                                "block text-xs",
                                r.pnl != null &&
                                  (r.pnl >= 0 ? "positive" : "negative")
                              )}
                            >
                              {money(r.pnl == null ? null : r.pnl / 100)}
                            </span>
                            <Change
                              value={
                                r.pnl == null || !r.costPaise
                                  ? null
                                  : (r.pnl / r.costPaise) * 100
                              }
                            />
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              ) : (
                <Blank
                  title="Your first investment starts with research"
                  description="Find a listing and place an eligible paper buy during its exchange session."
                />
              )}
            </section>
            {ranked.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Metric
                  label="Strongest holding"
                  value={instruments[ranked[0].key]?.symbol ?? ranked[0].key}
                  description={`${percent((ranked[0].pnl! / ranked[0].costPaise) * 100)} on remaining cost.`}
                />
                <Metric
                  label="Weakest holding"
                  value={
                    instruments[ranked.at(-1)!.key]?.symbol ??
                    ranked.at(-1)!.key
                  }
                  description={`${percent((ranked.at(-1)!.pnl! / ranked.at(-1)!.costPaise) * 100)} on remaining cost.`}
                />
              </div>
            )}
          </>
        )}
      </AccountGate>
    </div>
  )
}

export function ActivityPage() {
  const { account, instruments } = useStox()
  useMarketKeys([])
  return (
    <div className="flex flex-col gap-7">
      <Heading
        eyebrow="Every decision has a record"
        title="Your activity"
        description="Completed paper trades, with exchange-specific positions and execution prices."
      />
      <AccountGate>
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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Listing</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="hidden sm:table-cell">
                  Executed · IST
                </TableHead>
                <TableHead className="text-right">Shares</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {account.trades.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>
                    <Link
                      className="font-medium"
                      href={stockUrl({ key: t.key })}
                    >
                      {instruments[t.key]?.symbol ?? t.key}
                      <span className="block text-[10px] text-muted-foreground">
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
        ) : (
          <Blank
            title="No trades yet"
            description="Your completed paper buys and sells will appear here."
          />
        )}
      </AccountGate>
    </div>
  )
}
