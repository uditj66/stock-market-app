"use client"

import dynamic from "next/dynamic"
import Link from "next/link"
import { BriefcaseBusiness, Info } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { stockUrl } from "@/lib/stox/catalogue"
import { analytics, money, percent } from "@/lib/stox/domain"
import { changeDirection, displayName, formatChange } from "@/lib/stox/format"
import { cn } from "@/lib/utils"
import { useMarketKeys, useStox } from "./provider"
import { AccountGate, Change, Heading, LinkButton, stamp } from "./ui-patterns"

const PriceChart = dynamic(
  () => import("./charts").then((module) => module.PriceChart),
  {
    loading: () => (
      <Skeleton
        role="status"
        aria-label="Loading holdings chart"
        className="portfolio-chart-loading w-full"
      />
    ),
  }
)

function PortfolioInfo({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="portfolio-info"
            aria-label={label}
          />
        }
      >
        <Info aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{children}</TooltipContent>
    </Tooltip>
  )
}

export function PortfolioPage() {
  const { account, quotes, instruments } = useStox()
  const a = account ? analytics(account, quotes) : null
  useMarketKeys(account?.holdings.map((h) => h.key) ?? [])
  const ranked =
    a?.rows
      .filter((h) => h.pnl != null && h.costPaise > 0)
      .sort((x, y) => y.pnl! / y.costPaise - x.pnl! / x.costPaise) ?? []
  const hasHoldings = !!account?.holdings.length
  const hasHistory = (account?.snapshots.length ?? 0) >= 2

  return (
    <div className="portfolio-page flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Heading title="Holdings" />
        <Button
          variant="ghost"
          role="link"
          nativeButton={false}
          render={<Link href="/activity" />}
        >
          Trade history
        </Button>
      </div>
      <AccountGate layout="portfolio">
        {account && a && (
          <div className="portfolio-layout">
            <div className="portfolio-primary flex min-w-0 flex-col gap-4">
              <Card
                size="sm"
                className="portfolio-summary"
                aria-label="Holdings summary"
              >
                <CardHeader>
                  <div className="flex items-center gap-1 text-muted-foreground">
                    <span>Current value</span>
                    <PortfolioInfo label="Current value definition">
                      Holdings value plus total virtual cash, including reserved
                      cash.
                    </PortfolioInfo>
                  </div>
                  <CardTitle className="portfolio-total tabular-nums">
                    {money(a.total == null ? null : a.total / 100)}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="portfolio-summary-details">
                    {[
                      {
                        label: "Invested",
                        value: a.invested,
                        definition:
                          "Remaining purchase cost of your current holdings.",
                        returns: false,
                      },
                      {
                        label: "Unrealised P&L",
                        value: a.unrealised,
                        definition:
                          "Current holdings value minus remaining purchase cost.",
                        returns: true,
                      },
                      {
                        label: "Realised P&L",
                        value: a.realised,
                        definition:
                          "Completed sales minus weighted-average purchase cost.",
                        returns: true,
                      },
                    ].map(({ label, value, definition, returns }) => (
                      <div key={label}>
                        <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                          {label}
                          <PortfolioInfo label={`${label} definition`}>
                            {definition}
                          </PortfolioInfo>
                        </dt>
                        <dd
                          className={cn(
                            "font-semibold tabular-nums",
                            returns && changeDirection(value)
                          )}
                        >
                          {returns
                            ? formatChange(value == null ? null : value / 100)
                            : money(value == null ? null : value / 100)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </CardContent>
              </Card>
              {hasHoldings && (
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span>Prices as of {stamp(a.valuationAt)}</span>
                  <PortfolioInfo label="Valuation freshness">
                    {a.fresh
                      ? "Valued using the latest available quotes."
                      : "Some quotes are stale. This is not a current valuation."}
                  </PortfolioInfo>
                </div>
              )}
              {!a.complete && (
                <Alert>
                  <AlertTitle>Valuation is incomplete</AlertTitle>
                  <AlertDescription>
                    Some current prices are unavailable. Try again shortly.
                  </AlertDescription>
                </Alert>
              )}
              <section
                aria-labelledby="portfolio-holdings-title"
                className="portfolio-holdings-section min-w-0"
              >
                <h2
                  id="portfolio-holdings-title"
                  className="section-heading mb-4"
                >
                  Holdings ({a.rows.length})
                </h2>
                {a.rows.length ? (
                  <>
                    <div
                      className="portfolio-holdings-scroll"
                      role="region"
                      aria-label="Holdings table"
                      tabIndex={0}
                    >
                      <Table className="portfolio-holdings">
                        <TableHeader>
                          <TableRow>
                            <TableHead scope="col">Company</TableHead>
                            <TableHead scope="col" className="text-right">
                              Market price (1D %)
                            </TableHead>
                            <TableHead scope="col" className="text-right">
                              Returns (₹ and %)
                            </TableHead>
                            <TableHead scope="col" className="text-right">
                              Current / Invested
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {a.rows.map((r) => {
                            const i = instruments[r.key],
                              q = quotes[r.key]
                            const name = i ? displayName(i.name) : r.key
                            return (
                              <TableRow key={r.key} className="relative">
                                <TableCell>
                                  <Link
                                    href={stockUrl({ key: r.key })}
                                    title={name}
                                    aria-label={`${name} ${i?.symbol ?? ""} ${i?.exchange ?? ""}`}
                                    className="portfolio-holding-link block after:absolute after:inset-0"
                                  >
                                    <span
                                      className="block truncate font-medium"
                                      title={name}
                                    >
                                      {name}
                                    </span>
                                    <span className="block truncate text-xs text-muted-foreground">
                                      {i?.symbol ?? "Not available"}{" "}
                                      {i?.exchange}
                                    </span>
                                    <span className="block text-xs text-muted-foreground tabular-nums">
                                      {r.quantity.toLocaleString("en-IN")}{" "}
                                      {r.quantity === 1 ? "share" : "shares"} ·
                                      Avg.{" "}
                                      {money(
                                        r.quantity > 0
                                          ? r.costPaise / r.quantity / 100
                                          : null
                                      )}
                                    </span>
                                  </Link>
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  <span className="block font-semibold">
                                    {money(q?.price)}
                                  </span>
                                  <Change value={q?.changePct} />
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  <span
                                    className={cn(
                                      "block font-semibold",
                                      changeDirection(r.pnl)
                                    )}
                                  >
                                    {formatChange(
                                      r.pnl == null ? null : r.pnl / 100
                                    )}
                                  </span>
                                  <Change
                                    value={
                                      r.pnl == null || !r.costPaise
                                        ? null
                                        : (r.pnl / r.costPaise) * 100
                                    }
                                  />
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  <span className="block font-semibold">
                                    {money(
                                      r.marketValue == null
                                        ? null
                                        : r.marketValue / 100
                                    )}
                                  </span>
                                  <span className="block text-xs text-muted-foreground">
                                    {money(r.costPaise / 100)}
                                  </span>
                                </TableCell>
                              </TableRow>
                            )
                          })}
                        </TableBody>
                      </Table>
                    </div>
                    {ranked.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-4 text-xs text-muted-foreground">
                        {[
                          { label: "Strongest holding", row: ranked[0] },
                          { label: "Weakest holding", row: ranked.at(-1)! },
                        ].map(({ label, row }) => (
                          <p key={label}>
                            {label}: {instruments[row.key]?.symbol ?? row.key}{" "}
                            <span
                              className={cn(
                                "tabular-nums",
                                changeDirection(row.pnl)
                              )}
                            >
                              {percent((row.pnl! / row.costPaise) * 100)}
                            </span>
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <Empty className="p-12">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <BriefcaseBusiness aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>No holdings yet</EmptyTitle>
                      <EmptyDescription>
                        Explore companies and make your first paper investment.
                      </EmptyDescription>
                    </EmptyHeader>
                    <LinkButton href="/">Explore stocks</LinkButton>
                  </Empty>
                )}
              </section>
            </div>
            <aside
              className="portfolio-history-grid flex min-w-0 flex-col gap-6"
              aria-label="Account analytics"
            >
              <Card
                size="sm"
                className={cn(
                  "portfolio-history",
                  !hasHistory && "portfolio-history-empty"
                )}
              >
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <CardTitle>
                    <h2>Recorded account value</h2>
                  </CardTitle>
                  <PortfolioInfo label="Recorded account value details">
                    {percent(a.returnPct)} return on initial{" "}
                    {money(account.initialPaise / 100)}, including cash. Actual
                    recorded valuations only, at most once every five minutes.
                  </PortfolioInfo>
                </CardHeader>
                <CardContent className="min-w-0">
                  {hasHistory ? (
                    <PriceChart
                      points={account.snapshots}
                      label="Recorded account value"
                    />
                  ) : (
                    <Empty className="portfolio-history-placeholder p-0">
                      <EmptyHeader>
                        <EmptyTitle>
                          {account.snapshots.length
                            ? "More history needed"
                            : "No history yet"}
                        </EmptyTitle>
                        <EmptyDescription>
                          Your chart will appear after two recorded valuations.
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  )}
                </CardContent>
              </Card>
              {hasHoldings && (
                <Card size="sm" className="portfolio-allocation">
                  <CardHeader>
                    <CardTitle>
                      <h2>Allocation</h2>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {a.total != null && a.total > 0 ? (
                      [
                        { key: "cash", name: "Cash", value: account.cashPaise },
                        ...a.rows.map((r) => ({
                          key: r.key,
                          name: `${instruments[r.key]?.symbol ?? r.key} (${instruments[r.key]?.exchange ?? "Unavailable"})`,
                          value: r.marketValue!,
                        })),
                      ].map((r, n) => (
                        <div key={r.key}>
                          <p className="mb-2 flex justify-between gap-2 text-xs">
                            <span className="truncate" title={r.name}>
                              {r.name}
                            </span>
                            <span className="tabular-nums">
                              {percent((r.value / a.total!) * 100).replace(
                                /^\+/,
                                ""
                              )}
                            </span>
                          </p>
                          <div
                            className="portfolio-allocation-track"
                            aria-hidden="true"
                          >
                            <div
                              style={{
                                width: `${(r.value / a.total!) * 100}%`,
                                background:
                                  n % 5 === 0
                                    ? "var(--brand)"
                                    : `var(--chart-${(n % 5) + 1})`,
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
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Virtual cash: {money(account.cashPaise / 100)}
                    </p>
                  </CardContent>
                </Card>
              )}
            </aside>
          </div>
        )}
      </AccountGate>
    </div>
  )
}
