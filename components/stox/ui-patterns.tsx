"use client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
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
import { formatInstrumentValue } from "@/lib/stox/market-format"
import { quoteStatus } from "@/lib/stox/quote-state"
import { cn } from "@/lib/utils"
import { ArrowDownLeft, ArrowUpRight, Bookmark } from "lucide-react"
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
  return <span className="stock-mark">{i.symbol.slice(0, 3)}</span>
}

export function Change({ value }: { value: number | null | undefined }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs tabular-nums",
        value != null && (value >= 0 ? "positive" : "negative")
      )}
    >
      {value != null &&
        (value >= 0 ? (
          <ArrowUpRight className="size-3" />
        ) : (
          <ArrowDownLeft className="size-3" />
        ))}
      {percent(value)}
    </span>
  )
}

export function Blank({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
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

export function Loading() {
  return (
    <div aria-label="Loading data" className="flex flex-col gap-3">
      {[1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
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
    <div className="mt-5 flex items-center justify-between gap-3 text-xs text-muted-foreground">
      <span>
        {total.toLocaleString("en-IN")} results · Page {page} of{" "}
        {Math.max(1, Math.ceil(total / pageSize))}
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

export function CoverageNote({ coverage: c }: { coverage: Coverage }) {
  const now = useClock()
  const stale = c.snapshotAt && now - Date.parse(c.snapshotAt) > 30 * 60000
  return (
    <div className="flex flex-col gap-1 text-[11px] leading-relaxed text-muted-foreground">
      <p>
        {stale ? "Snapshot is stale · " : "Market snapshot · "}
        {stamp(c.snapshotAt)} · {c.priced.toLocaleString("en-IN")} /{" "}
        {c.snapshotListings.toLocaleString("en-IN")} listings priced
      </p>
      <p>
        Company ratios: {c.fundamentalsReady.toLocaleString("en-IN")} /{" "}
        {c.fundamentalsCompanies.toLocaleString("en-IN")} companies · Missing
        data stays unavailable while backfill progresses.
      </p>
    </div>
  )
}

export function Heading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string
  title: string
  description: string
}) {
  return (
    <div className="page-intro min-w-0">
      <p className="eyebrow mb-2">{eyebrow}</p>
      <h1 className="page-heading">{title}</h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
    </div>
  )
}

export function StockTable({
  list,
  ratios = false,
}: {
  list: (Instrument | ScreenRow)[]
  ratios?: boolean
}) {
  const { quotes, account, watch, notify, feedState } = useStox()
  return !list.length ? (
    <Blank
      title="No matching listings"
      description="Try broadening the filters. Listings missing a required metric are excluded from that filter."
    />
  ) : (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Company</TableHead>
          <TableHead className="text-right">Price</TableHead>
          <TableHead className="text-right">1D change</TableHead>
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
            q = quotes[i.key],
            saved = account?.watchlist.includes(i.key)
          return (
            <TableRow key={i.key}>
              <TableCell className="py-4">
                <Link
                  href={stockUrl(i)}
                  className="flex items-center gap-3"
                  aria-label={`${i.name} ${i.symbol} ${i.exchange}`}
                >
                  <span className="hidden sm:block">
                    <Mark i={i} />
                  </span>
                  <span>
                    <span className="hidden max-w-64 truncate font-medium sm:block">
                      {i.name}
                    </span>
                    <span className="text-xs sm:text-[10px] sm:text-muted-foreground">
                      {i.symbol} · {i.exchange} · {i.kind.toUpperCase()}
                    </span>
                    {i.status !== "active" && (
                      <Badge variant="outline">{i.status}</Badge>
                    )}
                  </span>
                </Link>
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {formatInstrumentValue(
                  ratios ? row.price : (q?.price ?? row.price),
                  i.kind
                )}
                {!ratios && (
                  <span
                    className="ml-2 inline-block w-24 text-left text-[10px] text-muted-foreground"
                    data-testid="quote-status"
                  >
                    {quoteStatus(q, feedState)}
                  </span>
                )}
              </TableCell>
              <TableCell className="text-right">
                <Change
                  value={
                    ratios ? row.changePct : (q?.changePct ?? row.changePct)
                  }
                />
              </TableCell>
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
                    {number(row.volume)}
                  </TableCell>
                </>
              )}
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${saved ? "Remove" : "Add"} ${i.symbol} ${i.exchange} ${saved ? "from" : "to"} watchlist`}
                  aria-pressed={!!saved}
                  onClick={() =>
                    void watch(i.key).catch((e) => notify(e.message))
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

export function AccountGate({ children }: { children: React.ReactNode }) {
  const { account, user } = useStox()
  return account ? (
    children
  ) : (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle>
          {user ? "Your account is loading" : "Make your research personal"}
        </CardTitle>
        <CardDescription>
          {user
            ? "If this persists, retry the account connection or sign in again."
            : "Sign in to save watchlists and build your paper portfolio."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Blank
          title="A fresh investing space"
          description="Your saved account starts with virtual cash and no invented positions or trades."
        />
      </CardContent>
      <CardFooter>
        <LinkButton href="/auth">Sign in or create account</LinkButton>
      </CardFooter>
    </Card>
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
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {description}
        </p>
      </CardContent>
    </Card>
  )
}
