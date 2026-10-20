"use client"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useRef, useState, useTransition } from "react"
import { useTheme } from "next-themes"
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownLeft,
  Bookmark,
  ChartNoAxesCombined,
  CandlestickChart,
  Check,
  ChevronRight,
  Compass,
  Filter,
  LogOut,
  Moon,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Wallet,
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
  TableRow,
  TableBody,
  TableCell,
} from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Separator } from "@/components/ui/separator"
import {
  INDEX_KEYS,
  stockUrl,
  type Instrument,
  type Fundamentals,
  type Coverage,
  type PageResult,
  type ScreenRow,
} from "@/lib/stox/catalogue"
import { analytics, money, percent } from "@/lib/stox/domain"
import { isCurrentQuote } from "@/lib/stox/quote-freshness"
import { MARKET } from "@/lib/stox/market-config"
import {
  CHART_RANGES,
  marketDate,
  type ChartRange,
} from "@/lib/stox/chart-history"
import { browserDatabase } from "@/lib/stox/supabase-browser"
import { cn } from "@/lib/utils"
import { useStox, useMarketKeys } from "./provider"
import { CandleChart } from "./candle-chart"
import type { Candle, TradingSession } from "@/lib/stox/candles"
import { mergeMinuteCandles } from "@/lib/stox/candles"
import { UNIVERSES, isUniverse } from "@/lib/stox/universes"
import { useRemote } from "@/hooks/use-remote"
import { useLiveFeed } from "@/hooks/use-live-feed"
import { quoteStatus } from "@/lib/stox/quote-state"
import { PriceChart } from "./charts"

const nav = [
  { href: "/", name: "Explore", icon: Compass },
  { href: "/screener", name: "Screener", icon: SlidersHorizontal },
  { href: "/watchlists", name: "Watchlist", icon: Bookmark },
  { href: "/portfolio", name: "Portfolio", icon: Wallet },
]
function useClock() {
  const [now, setNow] = useState(0)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(t)
  }, [])
  return now
}
const stamp = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }) + " IST"
    : "Not collected yet"
const number = (value: number | null | undefined, suffix = "") =>
  value == null
    ? "—"
    : value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + suffix
function Mark({ i }: { i: Instrument }) {
  return <span className="stock-mark">{i.symbol.slice(0, 3)}</span>
}
function Change({ value }: { value: number | null | undefined }) {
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
function Blank({ title, description }: { title: string; description: string }) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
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
function Loading() {
  return (
    <div aria-label="Loading data" className="flex flex-col gap-3">
      {[1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  )
}
function LinkButton({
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
function Pagination({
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
function CoverageNote({ coverage: c }: { coverage: Coverage }) {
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

export function Workspace({
  initialInstrument,
}: {
  initialInstrument?: Instrument
}) {
  const path = usePathname(),
    store = useStox(),
    { theme, setTheme } = useTheme(),
    now = useClock()
  const [search, setSearch] = useState(false)
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault()
        setSearch((v) => !v)
      }
    }
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [])
  const current = path.startsWith("/stocks/")
    ? (initialInstrument ??
      store.instruments[decodeURIComponent(path.slice(8))])
    : null
  const last = Object.values(store.quotes).reduce<string | null>(
    (latest, q) => (!latest || q.receivedAt > latest ? q.receivedAt : latest),
    null
  )
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-background focus:p-3"
      >
        Skip to content
      </a>
      <header className="border-b bg-background">
        <div className="app-width flex h-[86px] items-center justify-between gap-5">
          <Link
            href="/"
            aria-label="Stox home"
            className="flex items-center gap-2"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <ChartNoAxesCombined className="size-6" />
            </span>
            <span className="text-[27px] font-semibold tracking-[-.07em]">
              stox<span className="text-primary">.</span>
            </span>
          </Link>
          <nav
            aria-label="Main navigation"
            className="hidden h-full items-center gap-7 md:flex"
          >
            {nav.map(({ href, name, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="navigation-link"
                aria-current={
                  path === href || (href === "/" && !!current)
                    ? "page"
                    : undefined
                }
              >
                <Icon className="size-4" />
                {name}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              aria-label="Search stocks"
              onClick={() => setSearch(true)}
            >
              <Search data-icon="inline-start" />
              <span className="hidden lg:inline">Search all NSE & BSE</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle theme"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              <Sun className="hidden dark:block" />
              <Moon className="dark:hidden" />
            </Button>
            {store.user ? (
              <Link
                href="/settings"
                className="flex size-8 items-center justify-center rounded-full bg-accent font-semibold text-primary"
                aria-label="Account settings"
              >
                {store.user.email?.[0]?.toUpperCase()}
              </Link>
            ) : (
              <LinkButton href="/auth">Sign in</LinkButton>
            )}
          </div>
        </div>
        <nav
          aria-label="Mobile navigation"
          className="app-width flex justify-between gap-3 md:hidden"
        >
          {nav.map(({ href, name, icon: Icon }) => (
            <Link
              key={href}
              className="navigation-link"
              href={href}
              aria-current={path === href ? "page" : undefined}
            >
              <Icon className="size-3" />
              {name}
            </Link>
          ))}
        </nav>
      </header>
      <div className="border-b bg-secondary/60">
        <div className="app-width flex flex-wrap items-center justify-between gap-2 py-2 text-[11px] text-muted-foreground">
          <span>Real market data · NSE & BSE · Paper investing</span>
          <span className="flex gap-4">
            {last && (
              <span>
                {now - Date.parse(last) > 60000
                  ? "Quotes may be stale"
                  : "Quotes received"}{" "}
                · {stamp(last)}
              </span>
            )}
            <Link href="/settings" aria-label="Settings">
              <Settings2 className="size-3.5" />
            </Link>
          </span>
        </div>
      </div>
      <main id="main" className="app-width min-h-[75vh] py-9 md:py-12">
        {store.feedState === "Provider authentication required" && (
          <Alert className="mb-6">
            <AlertTitle>Market-data credentials need updating</AlertTitle>
            <AlertDescription>
              Update the Upstox token in the live-feed service and restart it.
              Your account remains signed in; snapshot data is still available.
            </AlertDescription>
          </Alert>
        )}
        {store.error && (
          <div className="mb-6">
            <ErrorBox
              message={store.error}
              retry={() => void store.refresh()}
            />
          </div>
        )}
        <Suspense fallback={<Loading />}>
          <div className="fade-in" key={path}>
            {path.startsWith("/stocks/") ? (
              <StockResolver
                value={decodeURIComponent(path.slice(8))}
                initial={current ?? undefined}
              />
            ) : path === "/screener" ? (
              <ScreenerPage />
            ) : path === "/watchlists" ? (
              <WatchlistPage />
            ) : path === "/portfolio" ? (
              <PortfolioPage />
            ) : path === "/activity" ? (
              <ActivityPage />
            ) : path === "/auth" ? (
              <AuthPage />
            ) : path === "/settings" ? (
              <SettingsPage />
            ) : (
              <ExplorePage openSearch={() => setSearch(true)} />
            )}
          </div>
        </Suspense>
      </main>
      <footer className="border-t">
        <div className="app-width flex flex-wrap justify-between gap-3 py-6 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-3.5" />
            Built for curiosity. Grounded in real data.
          </span>
          <span>
            Stox · Educational paper investing · No real orders or investment
            advice
          </span>
        </div>
      </footer>
      <SearchDialog open={search} setOpen={setSearch} />
      {store.notice && (
        <div
          role="status"
          className="fixed right-4 bottom-5 z-50 flex max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl border bg-popover p-4 text-sm shadow-lg"
        >
          <Check className="size-4 text-primary" />
          {store.notice}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss notification"
            onClick={() => store.notify("")}
          >
            <X />
          </Button>
        </div>
      )}
    </>
  )
}
function Heading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string
  title: string
  description: string
}) {
  return (
    <div>
      <p className="eyebrow mb-2">{eyebrow}</p>
      <h1 className="page-heading">{title}</h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
    </div>
  )
}
function SearchDialog({
  open,
  setOpen,
}: {
  open: boolean
  setOpen: (v: boolean) => void
}) {
  const router = useRouter(),
    [q, setQ] = useState(""),
    [exchange, setExchange] = useState(""),
    [page, setPage] = useState(1)
  const request = useRemote<PageResult<Instrument>>(
    open
      ? `/api/market?type=search&q=${encodeURIComponent(q)}&exchange=${exchange}&page=${page}`
      : null,
    250
  )
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Find your next idea</DialogTitle>
          <DialogDescription>
            Search all supported NSE and BSE stocks, ETFs, and indices.
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label="Search instruments"
          placeholder="Company, symbol or ISIN…"
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        <NativeSelect
          aria-label="Search exchange"
          value={exchange}
          onChange={(e) => {
            setExchange(e.target.value)
            setPage(1)
          }}
        >
          <NativeSelectOption value="">All exchanges</NativeSelectOption>
          <NativeSelectOption value="NSE">NSE</NativeSelectOption>
          <NativeSelectOption value="BSE">BSE</NativeSelectOption>
        </NativeSelect>
        <ErrorBox message={request.error} retry={request.retry} />
        <div className="max-h-80 overflow-y-auto">
          {request.loading ? (
            <Loading />
          ) : request.data?.data.length ? (
            request.data.data.map((i) => (
              <Button
                key={i.key}
                variant="ghost"
                className="h-auto w-full justify-between py-3"
                onClick={() => {
                  setOpen(false)
                  router.push(stockUrl(i))
                }}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Mark i={i} />
                  <span className="min-w-0 text-left">
                    <span className="block truncate">{i.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {i.symbol} · {i.exchange} · {i.kind.toUpperCase()}
                    </span>
                  </span>
                </span>
                <ChevronRight data-icon="inline-end" />
              </Button>
            ))
          ) : (
            !request.error && (
              <Blank
                title="No matching listings"
                description="Try a company name, ticker, or ISIN. Each exchange listing is shown separately."
              />
            )
          )}
        </div>
        {request.data && (
          <Pagination
            page={page}
            total={request.data.total}
            pageSize={request.data.pageSize}
            change={setPage}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
function StockResolver({
  value,
  initial,
}: {
  value: string
  initial?: Instrument
}) {
  const remote = useRemote<{ data: Instrument }>(
    initial
      ? null
      : `/api/market?type=instrument&key=${encodeURIComponent(value)}`
  )
  const i = initial ?? remote.data?.data
  return i ? (
    <StockPage instrument={i} />
  ) : remote.loading ? (
    <Loading />
  ) : (
    <ErrorBox
      message={remote.error || "This listing could not be found."}
      retry={remote.retry}
    />
  )
}
function ExplorePage({ openSearch }: { openSearch: () => void }) {
  const { quotes, instruments, loading } = useStox(),
    params = useSearchParams(),
    router = useRouter(),
    preset = ["gainers", "losers", "volume"].includes(params.get("sort") ?? "")
      ? params.get("sort")!
      : "gainers",
    universe = isUniverse(params.get("universe") ?? "")
      ? params.get("universe")!
      : "nifty50"
  function select(key: string, value: string) {
    const p = new URLSearchParams(params)
    p.set(key, value)
    router.replace(`/?${p}`, { scroll: false })
  }
  const live = useLiveFeed([], universe, preset)
  const screen = useRemote<PageResult<ScreenRow>>(
    `/api/market?type=screen&companies=true&universe=${universe}&sort=${preset}${preset === "gainers" ? "&changeMin=0.01" : preset === "losers" ? "&changeMax=-0.01" : ""}`,
    0,
    MARKET.snapshotPollMs
  )
  useMarketKeys(screen.data?.data.map((i) => i.key) ?? INDEX_KEYS)
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <Heading
          eyebrow="A little curiosity. A whole market to explore."
          title="Your next idea is out there."
          description="Research real businesses across NSE and BSE. Follow the numbers, ask better questions, and build your understanding."
        />
        <Button variant="outline" onClick={openSearch}>
          <Search data-icon="inline-start" />
          Search all listings
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {INDEX_KEYS.map((key) => {
          const i = instruments[key],
            q = quotes[key]
          return (
            <Link href={stockUrl({ key })} key={key}>
              <Card>
                <CardHeader className="flex items-center justify-between">
                  <CardTitle className="text-sm">
                    {i?.symbol ?? key.split("|")[1]}
                  </CardTitle>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  {loading && !q ? (
                    <Skeleton className="h-8 w-28" />
                  ) : (
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-2xl font-semibold tabular-nums">
                        {money(q?.price)}
                      </span>
                      <Change value={q?.changePct} />
                    </div>
                  )}
                  <p className="mt-3 text-[10px] text-muted-foreground">
                    Observation: {stamp(q?.asOf)}
                  </p>
                </CardContent>
              </Card>
            </Link>
          )
        })}
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="flex min-w-0 flex-col gap-7">
          <section className="relative isolate overflow-hidden rounded-2xl bg-secondary p-7">
            <div className="hero-grid absolute inset-y-0 right-0 -z-10 w-1/2" />
            <Badge variant="outline" className="mb-4 bg-background">
              A MARKET OF POSSIBILITIES
            </Badge>
            <h2 className="max-w-sm text-3xl leading-tight font-medium tracking-tight">
              Look beyond the
              <br />
              familiar names.
            </h2>
            <p className="mt-3 max-w-md text-xs leading-relaxed text-muted-foreground">
              Discover stocks and ETFs by price, trading activity, and company
              ratios. Every result leads to a real exchange listing.
            </p>
            <div className="mt-5">
              <LinkButton href="/screener">
                Open the screener
                <ArrowRight data-icon="inline-end" />
              </LinkButton>
            </div>
          </section>
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="section-heading">Across the market</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {live.state === "Live"
                    ? `Live rankings · ${live.covered}/${live.total} covered · ${stamp(live.asOf)}`
                    : `Snapshot rankings — as of ${stamp(screen.data?.coverage.snapshotAt)} · ${live.state}`}
                </p>
              </div>
              <ToggleGroup
                value={[preset]}
                onValueChange={(v) => {
                  if (v[0]) select("sort", String(v[0]))
                }}
                aria-label="Discovery preset"
              >
                <ToggleGroupItem value="volume">Active</ToggleGroupItem>
                <ToggleGroupItem value="gainers">Gainers</ToggleGroupItem>
                <ToggleGroupItem value="losers">Losers</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="mb-4">
              <NativeSelect
                aria-label="Stock group"
                value={universe}
                onChange={(e) => select("universe", e.target.value)}
              >
                {Object.entries(UNIVERSES).map(([id, label]) => (
                  <NativeSelectOption key={id} value={id}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <ErrorBox message={screen.error} retry={screen.retry} />
            {screen.loading ? (
              <Loading />
            ) : (
              screen.data && (
                <>
                  <StockTable
                    list={
                      live.state === "Live" && live.rankings
                        ? live.rankings
                        : screen.data.data
                    }
                  />
                  <div className="mt-4">
                    <CoverageNote coverage={screen.data.coverage} />
                  </div>
                </>
              )
            )}
            <div className="mt-5">
              <LinkButton
                href={`/screener?sort=${preset}&universe=${universe}&companies=true`}
                outline
              >
                View all matching listings
                <ArrowRight data-icon="inline-end" />
              </LinkButton>
            </div>
          </section>
        </div>
        <aside className="flex flex-col gap-5">
          <PortfolioPeek />
          {screen.data && (
            <Card>
              <CardHeader>
                <CardTitle>Market coverage</CardTitle>
                <CardDescription>
                  A universe beyond a shortlist.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tabular-nums">
                  {number(screen.data.coverage.activeListings)}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Active stocks, ETFs and indices
                </p>
                <Separator className="my-4" />
                <p className="text-[11px] text-muted-foreground">
                  Catalogue updated {stamp(screen.data.coverage.catalogueAt)}
                </p>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Keep the right perspective</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Screeners narrow your research. They don’t tell you what to buy.
                Snapshot prices can differ from the current quote on a stock
                page.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  )
}
function StockTable({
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
                {money(ratios ? row.price : (q?.price ?? row.price))}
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
const numericFilters = [
  ["priceMin", "Min price ₹"],
  ["priceMax", "Max price ₹"],
  ["changeMin", "Min 1D change %"],
  ["changeMax", "Max 1D change %"],
  ["volumeMin", "Min volume"],
  ["peMin", "Min P/E"],
  ["peMax", "Max P/E"],
  ["pbMin", "Min P/B"],
  ["pbMax", "Max P/B"],
  ["roeMin", "Min ROE %"],
  ["roceMin", "Min ROCE %"],
] as const
function ScreenerPage() {
  const params = useSearchParams(),
    router = useRouter(),
    token = params.toString()
  const [pending, startTransition] = useTransition()
  function navigate(url: string) {
    startTransition(() => router.replace(url, { scroll: false }))
  }
  const remote = useRemote<PageResult<ScreenRow>>(
    `/api/market?type=screen&${token}`,
    150,
    MARKET.snapshotPollMs
  )
  const [advanced, setAdvanced] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(params)
  )
  useEffect(
    () => setDraft(Object.fromEntries(new URLSearchParams(token))),
    [token]
  )
  const { notify } = useStox()
  useMarketKeys([])
  const page = Number(params.get("page") ?? 1)
  function change(key: string, value: string) {
    if (key !== "page") {
      setDraft((v) => ({ ...v, [key]: value }))
      return
    }
    const p = new URLSearchParams(token)
    p.set(key, value)
    navigate(`/screener?${p}`)
  }
  function apply() {
    const p = new URLSearchParams(
      Object.entries(draft).filter(([k, v]) => k !== "page" && v !== "")
    )
    navigate(`/screener?${p}`)
  }
  function preset(values: Record<string, string>) {
    navigate(`/screener?${new URLSearchParams(values)}`)
  }
  return (
    <div className="flex flex-col gap-7" aria-busy={pending}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Heading
          eyebrow="Find the businesses behind the numbers"
          title="Stock screener"
          description="Explore NSE and BSE with price, activity and financial-ratio filters. Results use a published snapshot, not a continuous market feed."
        />
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(window.location.href).then(
              () => notify("View link copied."),
              () =>
                notify(
                  "Copy the page URL from your address bar to share this view."
                )
            )
          }}
        >
          Copy view link
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => preset({ sort: "gainers", changeMin: "0.01" })}
        >
          Gainers
        </Button>
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => preset({ sort: "losers", changeMax: "-0.01" })}
        >
          Losers
        </Button>
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => preset({ sort: "volume", volumeMin: "1" })}
        >
          High volume
        </Button>
        <Button
          disabled={pending}
          variant="outline"
          onClick={() =>
            preset({
              sort: "pe",
              peMin: "0.01",
              peMax: "25",
              roeMin: "10",
              roceMin: "10",
            })
          }
        >
          Value & profitability
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Filter className="size-4" />
            Refine your research
          </CardTitle>
          <CardDescription>
            Value & profitability requires P/E above 0 and at most 25, with ROE
            and ROCE at least 10%. Missing metrics do not pass a numeric filter.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="universe">Stock group</FieldLabel>
              <NativeSelect
                disabled={pending}
                id="universe"
                value={draft.universe ?? "all"}
                onChange={(e) => change("universe", e.target.value)}
              >
                {Object.entries(UNIVERSES).map(([id, label]) => (
                  <NativeSelectOption key={id} value={id}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="screen-query">Company or symbol</FieldLabel>
              <Input
                disabled={pending}
                id="screen-query"
                value={draft.q ?? ""}
                placeholder="Search the market…"
                onChange={(e) => change("q", e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="screen-exchange">Exchange</FieldLabel>
              <NativeSelect
                disabled={pending}
                id="screen-exchange"
                value={draft.exchange ?? ""}
                onChange={(e) => change("exchange", e.target.value)}
              >
                <NativeSelectOption value="">NSE + BSE</NativeSelectOption>
                <NativeSelectOption value="NSE">NSE</NativeSelectOption>
                <NativeSelectOption value="BSE">BSE</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="screen-kind">Listing type</FieldLabel>
              <NativeSelect
                disabled={pending}
                id="screen-kind"
                value={draft.kind ?? ""}
                onChange={(e) => change("kind", e.target.value)}
              >
                <NativeSelectOption value="">Stocks + ETFs</NativeSelectOption>
                <NativeSelectOption value="equity">Stocks</NativeSelectOption>
                <NativeSelectOption value="etf">ETFs</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="screen-sort">Sort results</FieldLabel>
              <NativeSelect
                disabled={pending}
                id="screen-sort"
                value={draft.sort ?? "name"}
                onChange={(e) => change("sort", e.target.value)}
              >
                {[
                  ["name", "Company name"],
                  ["gainers", "1D change: highest"],
                  ["losers", "1D change: lowest"],
                  ["volume", "Volume: highest"],
                  ["price", "Price: lowest"],
                  ["pe", "P/E: lowest"],
                  ["roe", "ROE: highest"],
                ].map(([v, t]) => (
                  <NativeSelectOption key={v} value={v}>
                    {t}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </FieldGroup>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button disabled={pending} onClick={apply}>
              Apply filters
            </Button>
            <Button
              disabled={pending}
              variant="outline"
              onClick={() => setAdvanced((v) => !v)}
            >
              <SlidersHorizontal data-icon="inline-start" />
              {advanced ? "Hide" : "Show"} numeric & sector filters
            </Button>
            <Button
              disabled={pending}
              variant="ghost"
              onClick={() => {
                setDraft({})
                navigate("/screener")
              }}
            >
              Clear filters
            </Button>
          </div>
          {advanced && (
            <FieldGroup className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field>
                <FieldLabel htmlFor="sector">Sector</FieldLabel>
                <Input
                  disabled={pending}
                  id="sector"
                  list="sector-list"
                  placeholder="Exact sector name"
                  value={draft.sector ?? ""}
                  onChange={(e) => change("sector", e.target.value)}
                />
                <datalist id="sector-list">
                  {remote.data?.coverage.sectors.map((s) => (
                    <option value={s} key={s} />
                  ))}
                </datalist>
              </Field>
              {numericFilters.map(([key, label]) => (
                <Field key={key}>
                  <FieldLabel htmlFor={key}>{label}</FieldLabel>
                  <Input
                    disabled={pending}
                    id={key}
                    type="number"
                    step="any"
                    value={draft[key] ?? ""}
                    onChange={(e) => change(key, e.target.value)}
                  />
                </Field>
              ))}
            </FieldGroup>
          )}
        </CardContent>
      </Card>
      <ErrorBox message={remote.error} retry={remote.retry} />
      {remote.loading ? (
        <Loading />
      ) : (
        remote.data && (
          <>
            <CoverageNote coverage={remote.data.coverage} />
            <StockTable list={remote.data.data} ratios />
            <Pagination
              page={page}
              total={remote.data.total}
              pageSize={remote.data.pageSize}
              disabled={pending}
              change={(p) => change("page", String(p))}
            />
          </>
        )
      )}
      <p className="text-[11px] text-muted-foreground">
        Dual-exchange listings are separate results. Ratios are company-level
        data shared by ISIN; financial-data dates appear on each company’s
        research page. Company market capitalisation is not inferred from sector
        totals.
      </p>
    </div>
  )
}
function PortfolioPeek() {
  const { account, quotes } = useStox(),
    a = account ? analytics(account, quotes) : null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Your investing space</CardTitle>
        <CardDescription>
          {a
            ? "A clearer view of your decisions."
            : "Research freely. Save your progress."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {a ? (
          <>
            <p className="eyebrow">Portfolio value · includes cash</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">
              {money(a.total == null ? null : a.total / 100)}
            </p>
            <div className="mt-2">
              <Change value={a.returnPct} />
            </div>
            <Separator className="my-4" />
            <p className="flex justify-between text-xs">
              <span className="text-muted-foreground">Virtual cash</span>
              {money(account!.cashPaise / 100)}
            </p>
          </>
        ) : (
          <p className="text-xs leading-relaxed text-muted-foreground">
            Create an account to save watchlists and practise investing with
            ₹1,00,000 in virtual capital. Your account starts empty, with real
            market data throughout.
          </p>
        )}
      </CardContent>
      <CardFooter>
        <LinkButton href={a ? "/portfolio" : "/auth"}>
          {a ? "See portfolio" : "Create your account"}
          <ArrowRight data-icon="inline-end" />
        </LinkButton>
      </CardFooter>
    </Card>
  )
}
function AccountGate({ children }: { children: React.ReactNode }) {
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
function WatchlistPage() {
  const { account, instruments } = useStox()
  useMarketKeys(account?.watchlist ?? [])
  return (
    <div className="flex flex-col gap-7">
      <Heading
        eyebrow="Ideas worth following"
        title="Your watchlist"
        description="Follow the exact exchange listings you care about, across the whole market."
      />
      <AccountGate>
        <StockTable
          list={(account?.watchlist ?? [])
            .map((key) => instruments[key])
            .filter(Boolean)}
        />
        <div className="mt-5">
          <LinkButton href="/screener" outline>
            Discover more listings
          </LinkButton>
        </div>
      </AccountGate>
    </div>
  )
}
function Metric({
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
    <Card>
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
function PortfolioPage() {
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
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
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
function ActivityPage() {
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
function StockPage({ instrument: i }: { instrument: Instrument }) {
  const { quotes, watch, account, notify } = useStox(),
    q = quotes[i.key],
    now = useClock()
  const [range, setRange] = useState<ChartRange>("1D"),
    [interval, setIntervalValue] = useState("5"),
    [line, setLine] = useState(true),
    [showVolume, setShowVolume] = useState(false),
    [side, setSide] = useState<"buy" | "sell" | null>(null)
  const live = useLiveFeed([i.key])
  const resolution = range === "1D" ? (line ? "1" : interval) : "day"
  const chart = useRemote<{
    data: Candle[]
    sessions?: TradingSession[]
    sessionDate?: string | null
  }>(
    `/api/market?type=history&key=${encodeURIComponent(i.key)}&range=${range}&format=candles&interval=${resolution}&reconnect=${live.epoch}`,
    0,
    range === "1D" ? MARKET.candlePollMs : 0
  )
  const research = useRemote<{
    data: Instrument
    fundamentals: Fundamentals | null
  }>(`/api/market?type=instrument&key=${encodeURIComponent(i.key)}`)
  useMarketKeys([i.key])
  const f = research.data?.fundamentals,
    saved = account?.watchlist.includes(i.key),
    researchOnly =
      i.kind === "index" || i.lotSize !== 1 || i.status !== "active"
  const candles =
    range === "1D"
      ? mergeMinuteCandles(
          chart.data?.data ?? [],
          live.candles?.[i.key] ?? [],
          Number(resolution),
          chart.data?.sessions ?? []
        )
      : (chart.data?.data ?? [])
  const sessionDate =
    range === "1D" && candles.length
      ? marketDate(candles.at(-1)!.time)
      : chart.data?.sessionDate
  const today = marketDate(new Date())
  const previousClose =
    range === "1D" && sessionDate === today ? q?.close : null
  const rangeStart = previousClose ?? candles[0]?.close
  const rangeEnd = candles.at(-1)?.close
  const rangeChange =
    rangeStart != null && rangeEnd != null ? rangeEnd - rangeStart : null
  return (
    <div className="flex flex-col gap-7">
      <Link
        className="flex items-center gap-1 text-xs text-muted-foreground"
        href="/screener"
      >
        All listings
        <ChevronRight className="size-3" />
        {i.symbol}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Mark i={i} />
          <div>
            <h1 className="page-heading">{i.name}</h1>
            <p className="mt-2 text-xs text-muted-foreground">
              {i.symbol} · {i.exchange} · {i.kind.toUpperCase()} ·{" "}
              {i.isin ?? "Index"}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          onClick={() => void watch(i.key).catch((e) => notify(e.message))}
        >
          <Bookmark
            data-icon="inline-start"
            className={saved ? "fill-primary" : ""}
          />
          {saved ? "Watching" : "Add to watchlist"}
        </Button>
      </div>
      {i.status !== "active" && (
        <Alert>
          <AlertTitle>This listing is {i.status}</AlertTitle>
          <AlertDescription>
            Existing account records are preserved. New paper buys are disabled.
          </AlertDescription>
        </Alert>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card className="stock-chart-panel">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-4xl font-semibold tracking-tight tabular-nums">
                    {money(q?.price)}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <Change value={q?.changePct} />
                    <span className="text-xs text-muted-foreground">
                      {money(q?.change)} today
                    </span>
                  </div>
                  {rangeChange != null &&
                    rangeStart != null &&
                    rangeStart !== 0 && (
                      <p
                        className={cn(
                          "mt-2 text-xs tabular-nums",
                          rangeChange >= 0 ? "chart-gain" : "chart-loss"
                        )}
                      >
                        {rangeChange >= 0 ? "+" : ""}
                        {money(rangeChange)} (
                        {((rangeChange / rangeStart) * 100).toFixed(2)}%) ·{" "}
                        {range === "1D" ? "Session" : range}
                      </p>
                    )}
                </div>
                <Badge variant="outline">
                  {live.state === "Live"
                    ? "Live"
                    : live.state === "Market closed"
                      ? "Market closed"
                      : q && now - Date.parse(q.receivedAt) > 60000
                        ? "Stale quote"
                        : "Latest available quote"}
                </Badge>
              </div>
              <CardDescription>
                <span title={`Received ${stamp(q?.receivedAt)}`}>
                  Updated {stamp(q?.asOf)}
                </span>
                {sessionDate && sessionDate !== today && (
                  <span className="mt-1 block">
                    Showing last available session ·{" "}
                    {new Date(
                      `${sessionDate}T12:00:00+05:30`
                    ).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ErrorBox message={chart.error} retry={chart.retry} />
              {chart.loading ? (
                <Skeleton className="h-[360px] w-full sm:h-[500px]" />
              ) : candles.length ? (
                <CandleChart
                  key={`${i.key}:${range}:${resolution}:${line}:${showVolume}`}
                  candles={candles}
                  line={line}
                  volume={showVolume && i.kind !== "index"}
                  previousClose={previousClose}
                  intraday={range === "1D"}
                />
              ) : !chart.error ? (
                <Empty className="min-h-[300px] sm:min-h-[440px]">
                  <EmptyHeader>
                    <EmptyTitle>Price history unavailable</EmptyTitle>
                    <EmptyDescription>
                      No trading data was returned for this listing and range.
                      Try another range or retry.
                    </EmptyDescription>
                  </EmptyHeader>
                  <Button variant="outline" onClick={chart.retry}>
                    Retry chart
                  </Button>
                </Empty>
              ) : null}
            </CardContent>
            <CardFooter className="flex flex-wrap items-center justify-between gap-4">
              <div className="w-full overflow-x-auto pb-1">
                <ToggleGroup
                  className="chart-ranges"
                  value={[range]}
                  onValueChange={(v) => {
                    if (v[0]) setRange(v[0] as ChartRange)
                  }}
                  aria-label="Chart time range"
                  variant="outline"
                  spacing={2}
                >
                  {CHART_RANGES.map((r) => (
                    <ToggleGroupItem key={r} value={r} className="rounded-full">
                      {r}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <ToggleGroup
                  value={[line ? "line" : "candles"]}
                  onValueChange={(v) => {
                    if (v[0]) setLine(v[0] === "line")
                  }}
                  aria-label="Chart type"
                >
                  <ToggleGroupItem value="line">
                    <ChartNoAxesCombined />
                    Line
                  </ToggleGroupItem>
                  <ToggleGroupItem value="candles">
                    <CandlestickChart />
                    Candles
                  </ToggleGroupItem>
                </ToggleGroup>
                {range === "1D" && !line && (
                  <NativeSelect
                    aria-label="Candle interval"
                    value={interval}
                    onChange={(e) => setIntervalValue(e.target.value)}
                  >
                    {["1", "5", "15", "60"].map((v) => (
                      <NativeSelectOption key={v} value={v}>
                        {v} min
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                )}
              </div>
              {i.kind !== "index" && (
                <Field orientation="horizontal" className="w-auto">
                  <input
                    id="chart-volume"
                    type="checkbox"
                    checked={showVolume}
                    onChange={(e) => setShowVolume(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <FieldLabel htmlFor="chart-volume">Volume</FieldLabel>
                </Field>
              )}
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Market snapshot</CardTitle>
              <CardDescription>
                Missing fields remain unavailable, never zero.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-6 sm:grid-cols-3">
              {[
                ["Open", money(q?.open)],
                ["High", money(q?.high)],
                ["Low", money(q?.low)],
                ["Previous close", money(q?.close)],
                ["Volume", number(q?.volume)],
                ["52-week high", money(q?.weekHigh)],
                ["52-week low", money(q?.weekLow)],
              ].map(([label, v]) => (
                <div key={label}>
                  <p className="mb-2 text-xs text-muted-foreground">{label}</p>
                  <p className="font-medium tabular-nums">{v}</p>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Understand the business</CardTitle>
              <CardDescription>
                {f?.sector ??
                  (i.kind === "equity"
                    ? "Sector information has not been collected yet."
                    : "Company fundamentals do not apply to this listing type.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ErrorBox message={research.error} retry={research.retry} />
              {research.loading ? (
                <Loading />
              ) : (
                <>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {f?.description ??
                      (f?.profileStatus === "unavailable"
                        ? "A company profile is not available from the provider."
                        : "Company information is awaiting the fundamentals backfill.")}
                  </p>
                  <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4">
                    {[
                      ["P/E", number(f?.pe)],
                      ["P/B", number(f?.pb)],
                      ["ROE", number(f?.roe, "%")],
                      ["ROCE", number(f?.roce, "%")],
                    ].map(([label, v]) => (
                      <div key={label}>
                        <p className="text-xs text-muted-foreground">{label}</p>
                        <p className="mt-2 text-lg font-medium">{v}</p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
            <CardFooter>
              <p className="text-[10px] text-muted-foreground">
                Ratios collected {stamp(f?.ratiosAt)} · Profile collected{" "}
                {stamp(f?.profileAt)} · Shared by company ISIN across exchange
                listings.
              </p>
            </CardFooter>
          </Card>
        </div>
        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Put your research into practice</CardTitle>
              <CardDescription>
                Virtual money. Real market quotes.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="mb-4 flex justify-between text-xs">
                <span className="text-muted-foreground">Virtual cash</span>
                {money(account ? account.cashPaise / 100 : null)}
              </p>
              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  disabled={researchOnly}
                  onClick={() => setSide("buy")}
                >
                  Paper buy
                </Button>
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={
                    i.kind === "index" ||
                    i.lotSize !== 1 ||
                    i.status === "suspended"
                  }
                  onClick={() => setSide("sell")}
                >
                  Paper sell
                </Button>
              </div>
              <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
                {researchOnly
                  ? "This listing is research-only for new buys. Indices and lot sizes other than one are not paper traded."
                  : `Orders require the regular ${i.exchange} session and a recent provider-verified price.`}
              </p>
            </CardContent>
            <CardFooter>
              <Badge variant="secondary">No real brokerage orders</Badge>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Listing details</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-xs">
              <p>Exchange: {i.exchange}</p>
              <p>Classification: {i.classification}</p>
              <p>Lot size: {i.lotSize || "Unavailable"}</p>
              <p>Status: {i.status}</p>
              <p className="text-muted-foreground">
                Catalogue {stamp(i.importedAt)}
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
      <TradeDialog
        key={`${i.key}:${side ?? "closed"}`}
        instrument={i}
        side={side}
        close={() => setSide(null)}
      />
    </div>
  )
}
function TradeDialog({
  instrument: i,
  side,
  close,
}: {
  instrument: Instrument
  side: "buy" | "sell" | null
  close: () => void
}) {
  const { account, trade, quotes, sessions } = useStox(),
    now = useClock(),
    q = quotes[i.key]
  const [quantity, setQuantity] = useState("1"),
    [error, setError] = useState(""),
    [pending, setPending] = useState(false)
  const id = useRef<string | null>(null)
  const qty = Number(quantity),
    open = sessions[i.exchange]?.status === "NORMAL_OPEN",
    fresh = isCurrentQuote(q, now),
    canExecute = open && fresh
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!side || pending || !canExecute) return
    id.current ??= crypto.randomUUID()
    setPending(true)
    setError("")
    try {
      await trade(i.key, side, qty, id.current)
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Order failed.")
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open={!!side}
      onOpenChange={(v) => {
        if (!v && !pending) close()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Paper {side} · {i.symbol}
          </DialogTitle>
          <DialogDescription>
            {i.exchange} listing · Real market-price simulation. No real money
            is used.
          </DialogDescription>
        </DialogHeader>
        {!account ? (
          <>
            <p className="text-sm text-muted-foreground">
              Sign in to start your paper portfolio.
            </p>
            <LinkButton href="/auth">Sign in</LinkButton>
          </>
        ) : (
          <form onSubmit={submit}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="quantity">Number of shares</FieldLabel>
                <Input
                  id="quantity"
                  type="number"
                  step="1"
                  min="1"
                  max="100000"
                  required
                  disabled={pending}
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(e.target.value)
                    id.current = null
                  }}
                />
                <FieldDescription>
                  {side === "sell"
                    ? `${account.holdings.find((h) => h.key === i.key)?.quantity ?? 0} shares owned on ${i.exchange}`
                    : `${money(account.cashPaise / 100)} virtual cash available`}
                </FieldDescription>
              </Field>
              <p className="flex justify-between rounded-lg bg-secondary p-3 text-sm">
                <span>Estimated value</span>
                <span>
                  {money(q?.price != null && qty > 0 ? q.price * qty : null)}
                </span>
              </p>
              {!canExecute && (
                <p role="status" className="text-xs text-muted-foreground">
                  {open
                    ? "Waiting for a current, verifiable quote."
                    : `The regular ${i.exchange} session is closed or unavailable.`}
                </p>
              )}
              <p className="text-[11px] text-muted-foreground">
                Whole shares only. No fees, slippage, short selling or
                corporate-action adjustments. The server determines the
                execution price.
              </p>
              {error && (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              )}
              <Button
                type="submit"
                disabled={
                  pending ||
                  !canExecute ||
                  !Number.isSafeInteger(qty) ||
                  qty < 1 ||
                  qty > 100000
                }
              >
                {pending ? "Submitting…" : `Confirm paper ${side}`}
              </Button>
            </FieldGroup>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
function SettingsPage() {
  const { user, signOut } = useStox(),
    { theme, setTheme } = useTheme()
  useMarketKeys([])
  return (
    <div className="flex max-w-3xl flex-col gap-7">
      <Heading
        eyebrow="Make yourself at home"
        title="Settings"
        description="Your account, appearance and investing assumptions."
      />
      <Card>
        <CardHeader>
          <CardTitle>Your account</CardTitle>
          <CardDescription>
            {user?.email ?? "You’re browsing real market research as a guest."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {user ? (
            <Button variant="outline" onClick={() => void signOut()}>
              <LogOut data-icon="inline-start" />
              Sign out
            </Button>
          ) : (
            <LinkButton href="/auth">Sign in or create an account</LinkButton>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <ToggleGroup
            value={[theme ?? "light"]}
            onValueChange={(v) => {
              if (v[0]) setTheme(String(v[0]))
            }}
            aria-label="Theme"
          >
            {["light", "dark", "system"].map((v) => (
              <ToggleGroupItem key={v} value={v}>
                {v}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>How Stox works</CardTitle>
          <CardDescription>
            Clear assumptions make better experiments.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
          <p>
            New accounts start with ₹1,00,000 virtual cash and no holdings.
            Quotes, charts and company data come from Upstox. There is no
            sample-data mode.
          </p>
          <p>
            Market-wide screening uses periodic published snapshots. Stock pages
            and your account use more frequent quote updates, subject to
            provider budgets. Missing metrics are unavailable, not estimated.
          </p>
          <p>
            Eligible whole-share paper trades require the selected exchange’s
            regular session and a current quote. Suspended listings and
            unsupported lot sizes cannot be traded. Buy/sell costs use
            weighted-average purchase cost.
          </p>
          <p>
            Fees, slippage, dividends, splits, leverage and short selling are
            excluded. Stox is an educational project, not a brokerage or
            personalised investment adviser.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
function AuthPage() {
  const { user } = useStox(),
    router = useRouter(),
    db = browserDatabase()
  const [flow, setFlow] = useState("signin"),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [message, setMessage] = useState(""),
    [pending, setPending] = useState(false)
  useEffect(() => {
    if (window.location.hash.includes("type=recovery")) setFlow("update")
    const sub = db?.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setFlow("update")
    })
    return () => sub?.data.subscription.unsubscribe()
  }, [db])
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!db) return
    setPending(true)
    setMessage("")
    try {
      if (flow === "reset") {
        const { error } = await db.auth.resetPasswordForEmail(email, {
          redirectTo: `${location.origin}/auth`,
        })
        if (error) throw error
        setMessage("Check your email for a password reset link.")
      } else if (flow === "update") {
        const { error } = await db.auth.updateUser({ password })
        if (error) throw error
        setMessage("Password updated.")
        setFlow("signin")
      } else {
        const { data, error } =
          flow === "signup"
            ? await db.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: `${location.origin}/auth` },
              })
            : await db.auth.signInWithPassword({ email, password })
        if (error) throw error
        if (data.session) router.push("/portfolio")
        else
          setMessage("Check your email to confirm your account, then sign in.")
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Authentication failed.")
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="mx-auto grid max-w-4xl items-center gap-12 py-8 md:grid-cols-2">
      <div>
        <Badge variant="secondary" className="mb-5">
          A more thoughtful way to start
        </Badge>
        <h1 className="page-heading">
          Your curiosity.
          <br />
          Your investing journey.
        </h1>
        <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Research real businesses. Keep your own watchlist. Practise with
          virtual capital and understand every decision through your portfolio.
        </p>
        <p className="mt-6 text-xs text-muted-foreground">
          New accounts begin with ₹1,00,000 virtual cash and no seeded
          positions.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            {flow === "signup"
              ? "Create your Stox account"
              : flow === "reset"
                ? "Reset your password"
                : flow === "update"
                  ? "Choose a new password"
                  : "Welcome to Stox"}
          </CardTitle>
          <CardDescription>
            {db
              ? "A personal home for your research."
              : "Account services are not configured."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {user && flow !== "update" && (
            <p className="mb-4 text-xs text-primary">
              Signed in as {user.email}.{" "}
              <Link href="/portfolio" className="underline">
                Open portfolio
              </Link>
            </p>
          )}
          <form onSubmit={submit}>
            <FieldGroup>
              {flow !== "update" && (
                <Field>
                  <FieldLabel htmlFor="email">Email address</FieldLabel>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    disabled={!db || pending}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
              )}
              {flow !== "reset" && (
                <Field>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Input
                    id="password"
                    type="password"
                    minLength={8}
                    autoComplete={
                      flow === "signin" ? "current-password" : "new-password"
                    }
                    required
                    disabled={!db || pending}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <FieldDescription>At least 8 characters.</FieldDescription>
                </Field>
              )}
              {message && (
                <p role="status" className="text-xs">
                  {message}
                </p>
              )}
              <Button type="submit" disabled={!db || pending}>
                {pending
                  ? "Please wait…"
                  : flow === "signup"
                    ? "Create account"
                    : flow === "reset"
                      ? "Send reset link"
                      : flow === "update"
                        ? "Update password"
                        : "Sign in"}
              </Button>
            </FieldGroup>
          </form>
          <div className="mt-4 flex flex-wrap justify-between gap-2">
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setFlow(flow === "signup" ? "signin" : "signup")
                setMessage("")
              }}
            >
              {flow === "signup"
                ? "Already have an account?"
                : "Create an account"}
            </Button>
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setFlow("reset")
                setMessage("")
              }}
            >
              Forgot password?
            </Button>
          </div>
        </CardContent>
        <CardFooter>
          <LinkButton href="/" outline>
            Continue researching as a guest
          </LinkButton>
        </CardFooter>
      </Card>
    </div>
  )
}
