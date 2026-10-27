"use client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
  stockUrl,
  type Coverage,
  type Instrument,
  type ScreenRow,
} from "@/lib/stox/catalogue"
import { percent } from "@/lib/stox/domain"
import {
  formatInstrumentValue,
  formatMarketChange,
  type MarketUnit,
} from "@/lib/stox/market-format"
import {
  changeDirection,
  displayName,
  formatVolume,
  symbolInitials,
} from "@/lib/stox/format"
import { cn } from "@/lib/utils"
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bookmark,
  Info,
  SearchX,
  UserRound,
} from "lucide-react"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import Link from "next/link"
import { useClock } from "@/hooks/use-clock"
import { useStox } from "./provider"

export { useClock }

export const stamp = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }) + " IST"
    : "Not collected yet"

export const number = (value: number | null | undefined, suffix = "") =>
  value == null
    ? "—"
    : value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + suffix

export function Mark({ i }: { i: Instrument }) {
  return (
    <span className="stock-mark" aria-hidden="true">
      {symbolInitials(i.symbol)}
    </span>
  )
}

export function Change({ value }: { value: number | null | undefined }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs tabular-nums",
        changeDirection(value)
      )}
    >
      {changeDirection(value) !== "neutral" &&
        (value! > 0 ? (
          <ArrowUpRight aria-hidden="true" className="size-3" />
        ) : (
          <ArrowDownLeft aria-hidden="true" className="size-3" />
        ))}
      {percent(value)}
    </span>
  )
}

export function MarketChange({
  amount,
  percentage,
  unit = "currency",
}: {
  amount: number | null | undefined
  percentage: number | null | undefined
  unit?: MarketUnit
}) {
  const text = formatMarketChange(amount, unit, percentage ?? null)
  return (
    <span
      className={cn(
        "market-change tabular-nums",
        changeDirection(amount ?? percentage)
      )}
      title={text}
    >
      {text}
    </span>
  )
}

export function Blank({
  title,
  description,
  action,
  icon,
}: {
  title: string
  description: string
  action?: React.ReactNode
  icon?: React.ReactNode
}) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {icon ?? <SearchX aria-hidden="true" />}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action ?? <LinkButton href="/">Explore stocks</LinkButton>}
    </Empty>
  )
}

export function ErrorBox({
  message,
  retry,
}: {
  message: string
  retry?: () => void
}) {
  return message ? (
    <Alert variant="destructive">
      <AlertTitle>Unable to load this view</AlertTitle>
      <AlertDescription>
        {message}
        {retry && (
          <Button variant="outline" size="sm" onClick={retry}>
            Retry
          </Button>
        )}
      </AlertDescription>
    </Alert>
  ) : null
}

export function Loading({
  layout = "list",
  label = "Loading data",
}: {
  layout?: "list" | "stock" | "portfolio" | "watchlist" | "orders"
  label?: string
}) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className="flex min-w-0 flex-col gap-4"
    >
      {layout === "stock" ? (
        <>
          <Skeleton className="h-12 w-60" />
          <Skeleton className="stock-chart-placeholder w-full" />
        </>
      ) : layout === "portfolio" ? (
        <div className="portfolio-layout">
          <div className="flex min-w-0 flex-col gap-6">
            <Skeleton className="h-44 w-full" />
            <div className="flex flex-col gap-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <Skeleton className="portfolio-chart-loading w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        </div>
      ) : (
        <>
          {layout === "orders" && (
            <div className="grid gap-4 sm:grid-cols-3">
              {[0, 1, 2].map((n) => (
                <Skeleton key={n} className="h-24 w-full" />
              ))}
            </div>
          )}
          {layout === "watchlist" && <Skeleton className="h-12 w-full" />}
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </>
      )}
    </div>
  )
}

export function LinkButton({
  href,
  children,
  outline = false,
}: {
  href: string
  children: React.ReactNode
  outline?: boolean
}) {
  return (
    <Button
      variant={outline ? "outline" : "default"}
      role="link"
      nativeButton={false}
      render={<Link href={href} />}
    >
      {children}
    </Button>
  )
}

export function Pagination({
  page,
  total,
  pageSize,
  change,
  disabled = false,
}: {
  page: number
  total: number
  pageSize: number
  change: (p: number) => void
  disabled?: boolean
}) {
  return (
    <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
      <span>
        <span role="status">
          {total.toLocaleString("en-IN")} results · Page {page} of{" "}
          {Math.max(1, Math.ceil(total / pageSize))}
        </span>
      </span>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => change(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page * pageSize >= total}
          onClick={() => change(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

export function CoverageNote({
  coverage: c,
  liveAt,
}: {
  coverage: Coverage
  liveAt?: string
}) {
  return (
    <div className="flex items-center gap-1 text-xs leading-relaxed text-muted-foreground">
      <p>
        {liveAt
          ? `Live prices as of ${stamp(liveAt)}`
          : c.snapshotAt
            ? `Prices as of ${stamp(c.snapshotAt)}`
            : "Prices not available"}
      </p>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Price freshness details"
            />
          }
        >
          <Info aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>
          {liveAt
            ? "Rankings and prices use the live feed for the selected stock group. Company ratios may be unavailable."
            : "These prices belong to the published market refresh shown above. Individual quote observation times can differ; prices or company ratios may be unavailable."}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

export function Heading({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <div className="page-intro min-w-0">
      <h1 className="page-heading">{title}</h1>
      {description && (
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  )
}

export function StockTable({
  list,
  ratios = false,
  layout = "standard",
  emptyAction,
  sparkline,
  quoteMode = "current",
}: {
  list: (Instrument | ScreenRow)[]
  ratios?: boolean
  layout?: "standard" | "explore"
  emptyAction?: React.ReactNode
  sparkline?: (
    instrument: Instrument,
    direction: ReturnType<typeof changeDirection>
  ) => React.ReactNode
  quoteMode?: "current" | "generation"
}) {
  const { quotes, account, watch, notify } = useStox()
  const stacked = layout === "explore"
  return !list.length ? (
    <Blank
      title="No matching listings"
      description="Try broadening the filters. Listings missing a required metric are excluded from that filter."
      action={emptyAction}
    />
  ) : (
    <Table
      data-density={ratios ? "dense" : "airy"}
      className={stacked ? "explore-table" : undefined}
    >
      {stacked && (
        <colgroup>
          <col />
          {sparkline && <col className="explore-chart-column" />}
          <col className="explore-price-column" />
          {sparkline && <col className="explore-volume-column" />}
          <col className="explore-bookmark-column" />
        </colgroup>
      )}
      <TableHeader>
        <TableRow>
          <TableHead>Company</TableHead>
          {sparkline && <TableHead>Intraday trend</TableHead>}
          <TableHead className="text-right">
            {stacked ? "Price / 1D change" : "Price"}
          </TableHead>
          {!stacked && <TableHead className="text-right">1D change</TableHead>}
          {sparkline && <TableHead className="text-right">Volume</TableHead>}
          {ratios && (
            <>
              <TableHead className="text-right">P/E</TableHead>
              <TableHead className="text-right">P/B</TableHead>
              <TableHead className="text-right">ROE</TableHead>
              <TableHead className="text-right">ROCE</TableHead>
              <TableHead className="text-right">Volume</TableHead>
            </>
          )}
          <TableHead>
            <span className="sr-only">Watchlist</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.map((i) => {
          const row = i as ScreenRow,
            q = quoteMode === "generation" ? undefined : quotes[i.key],
            saved = account?.watchlist.includes(i.key)
          return (
            <TableRow key={i.key} className="relative">
              <TableCell className="py-4">
                <Link
                  href={stockUrl(i)}
                  className="flex items-center gap-3 after:absolute after:inset-0"
                  aria-label={`${displayName(i.name)} ${i.symbol} ${i.exchange}`}
                >
                  <span className="hidden sm:block">
                    <Mark i={i} />
                  </span>
                  <span className="min-w-0">
                    <span
                      className="block max-w-48 truncate font-medium sm:max-w-64"
                      title={displayName(i.name)}
                    >
                      {displayName(i.name)}
                    </span>
                    <span className="text-xs sm:text-xs sm:text-muted-foreground">
                      {stacked ? i.symbol : `${i.symbol} (${i.exchange})`}
                    </span>
                    {i.status !== "active" && (
                      <Badge variant="outline">{i.status}</Badge>
                    )}
                  </span>
                </Link>
              </TableCell>
              {sparkline && (
                <TableCell>
                  {sparkline(
                    i,
                    changeDirection(
                      q?.change ?? q?.changePct ?? row.change ?? row.changePct
                    )
                  )}
                </TableCell>
              )}
              <TableCell className="text-right font-medium tabular-nums">
                <span className={stacked ? "explore-price" : undefined}>
                  {formatInstrumentValue(
                    ratios ? row.price : (q?.price ?? row.price),
                    i.kind
                  )}
                </span>
                {stacked && (
                  <MarketChange
                    amount={quoteMode === "generation" ? row.change : q?.change}
                    percentage={q?.changePct ?? row.changePct}
                    unit={i.kind === "index" ? "index" : "currency"}
                  />
                )}
              </TableCell>
              {!stacked && (
                <TableCell className="text-right">
                  <Change
                    value={
                      ratios ? row.changePct : (q?.changePct ?? row.changePct)
                    }
                  />
                </TableCell>
              )}
              {sparkline && (
                <TableCell className="text-right tabular-nums">
                  {formatVolume(q?.volume ?? row.volume)}
                </TableCell>
              )}
              {ratios && (
                <>
                  <TableCell className="text-right tabular-nums">
                    {number(row.pe)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(row.pb)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(row.roe, "%")}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(row.roce, "%")}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatVolume(row.volume)}
                  </TableCell>
                </>
              )}
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="relative"
                  aria-label={`${saved ? "Remove" : "Add"} ${i.symbol} ${i.exchange} ${saved ? "from" : "to"} watchlist`}
                  aria-pressed={!!saved}
                  onClick={() =>
                    void watch(i.key, { instrument: i }).catch((e) =>
                      notify(e.message)
                    )
                  }
                >
                  <Bookmark
                    className={saved ? "fill-primary text-primary" : ""}
                  />
                </Button>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

export function AccountGate({
  children,
  layout = "portfolio",
}: {
  children: React.ReactNode
  layout?: "portfolio" | "watchlist" | "orders"
}) {
  const { account, accountStatus, accountError, retryAccount, ready } =
    useStox()
  if (!ready || (!account && accountStatus === "loading"))
    return (
      <Loading
        layout={layout}
        label={`Loading ${layout === "portfolio" ? "holdings" : layout}`}
      />
    )
  if (accountStatus === "guest")
    return (
      <Blank
        title="Sign in to continue"
        description="Sign in to save watchlists and build your paper holdings."
        icon={<UserRound aria-hidden="true" />}
        action={<LinkButton href="/auth">Sign in or create account</LinkButton>}
      />
    )
  return (
    <>
      {accountError && (
        <ErrorBox message={accountError} retry={() => void retryAccount()} />
      )}
      {account && children}
    </>
  )
}

export function Metric({
  label,
  value,
  description,
  positive,
}: {
  label: string
  value: string
  description: string
  positive?: boolean
}) {
  return (
    <Card className="metric-card">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle
          className={cn(
            "text-2xl tabular-nums",
            positive != null && (positive ? "positive" : "negative")
          )}
        >
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      </CardContent>
    </Card>
  )
}
