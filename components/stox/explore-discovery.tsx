"use client"
import { useEffect, useState, useTransition, type ReactNode } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  ArrowRight,
  Bookmark,
  Compass,
  Layers,
  ReceiptText,
  SlidersHorizontal,
  Wallet,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useRemote } from "@/hooks/use-remote"
import { useRankingDiscovery } from "@/hooks/use-ranking-discovery"
import {
  INDEX_KEYS,
  stockUrl,
  type Instrument,
  type ScreenRow,
} from "@/lib/stox/catalogue"
import type {
  DiscoveryResult,
  MtfStock,
  NewsArticle,
  SectorTrend,
} from "@/lib/stox/discovery"
import { cn } from "@/lib/utils"
import { money } from "@/lib/stox/domain"
import { changeDirection, displayName, formatPercent } from "@/lib/stox/format"
import { formatMarketValue } from "@/lib/stox/market-format"
import { MARKET } from "@/lib/stox/market-config"
import { readRecent } from "@/lib/stox/recently-viewed"
import { UNIVERSES, isUniverse } from "@/lib/stox/universes"
import { useMarketKeys, useStox } from "./provider"
import { MarketSelect, MarketOption } from "./market-select"
import {
  Change,
  CoverageNote,
  ErrorBox,
  Heading,
  Mark,
  MarketChange,
  StockTable,
  stamp,
} from "./ui-patterns"
import { ExploreSparkline } from "./explore-sparkline"
import { useClock } from "@/hooks/use-clock"

function NoData({ children }: { children: ReactNode }) {
  return (
    <Empty className="p-6">
      <EmptyHeader>
        <EmptyTitle>No data available</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
function Section({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section className="explore-section" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-heading">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
function SeeAll({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      className="explore-results-link inline-flex items-center gap-2 text-sm text-primary"
      href={href}
    >
      {children}
      <ArrowRight className="size-3" aria-hidden="true" />
    </Link>
  )
}
function ResourceState({
  resource,
  empty,
  table = false,
}: {
  resource: {
    loading: boolean
    error: string
    retry: () => void
    data: unknown
  }
  empty?: boolean
  table?: boolean
}) {
  return (
    <>
      <ErrorBox message={resource.error} retry={resource.retry} />
      {resource.loading && (
        <div
          className={
            table
              ? "flex flex-col gap-3 rounded-xl border p-3"
              : "explore-card-grid"
          }
          role="status"
          aria-label="Loading discovery section"
        >
          {(table ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3]).map((n) => (
            <Skeleton
              key={n}
              className={table ? "h-14 w-full" : "h-36 w-full"}
            />
          ))}
        </div>
      )}
      {!resource.loading && !resource.error && empty && (
        <NoData>Check again after the next market update.</NoData>
      )}
    </>
  )
}
function Freshness({
  value,
}: {
  value: Pick<DiscoveryResult<unknown>, "asOf" | "stale" | "fetchedAt">
}) {
  return (
    <p className="text-xs text-muted-foreground">
      {value.stale ? "Cached data · " : ""}As of{" "}
      {stamp(value.asOf ?? value.fetchedAt)}
    </p>
  )
}
function StockCards({ list }: { list: (Instrument | ScreenRow)[] }) {
  return (
    <div className="explore-card-grid">
      {list.map((i) => {
        const row = i as ScreenRow
        return (
          <Link
            key={i.key}
            href={stockUrl(i)}
            className="explore-stock-card"
            aria-label={`${displayName(i.name)} ${i.symbol} ${i.exchange}`}
          >
            <Card size="sm">
              <CardHeader>
                <Mark i={i} />
                <CardTitle>
                  <span className="line-clamp-2" title={displayName(i.name)}>
                    {displayName(i.name)}
                  </span>
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  {i.symbol} · {i.exchange}
                </p>
              </CardHeader>
              <CardContent>
                <p className="font-semibold tabular-nums">{money(row.price)}</p>
                <Change value={row.changePct} />
              </CardContent>
            </Card>
          </Link>
        )
      })}
    </div>
  )
}
function SectorRows({ rows }: { rows: SectorTrend[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Sector</TableHead>
          <TableHead>Gainers / Losers</TableHead>
          <TableHead className="text-right">Avg. 1D change</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.sector}>
            <TableCell>
              <Link
                href={`/screener?companies=true&sector=${encodeURIComponent(row.sector)}`}
                className="explore-results-link block font-medium"
              >
                {row.sector}
              </Link>
              <p className="text-xs text-muted-foreground">
                {row.priced} of {row.total} companies priced
              </p>
            </TableCell>
            <TableCell>
              <div className="flex justify-between gap-2 text-xs tabular-nums">
                <span className="positive">{row.gainers}</span>
                <span className="negative">{row.losers}</span>
              </div>
              <div
                className="explore-breadth"
                role="img"
                aria-label={`${row.gainers} gainers, ${row.losers} losers, ${row.unchanged} unchanged`}
              >
                <span
                  style={{
                    width: `${row.priced ? (row.gainers / row.priced) * 100 : 0}%`,
                  }}
                />
                <span
                  style={{
                    width: `${row.priced ? (row.losers / row.priced) * 100 : 0}%`,
                  }}
                />
              </div>
            </TableCell>
            <TableCell
              className={cn(
                "text-right tabular-nums",
                changeDirection(row.averageChange)
              )}
            >
              {formatPercent(row.averageChange)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
const tools = [
  { label: "ETFs", href: "/screener?kind=etf&sort=volume", icon: Layers },
  { label: "All stocks screener", href: "/screener", icon: SlidersHorizontal },
  { label: "Watchlist", href: "/watchlists", icon: Bookmark },
  { label: "Holdings", href: "/portfolio", icon: Wallet },
  { label: "Orders", href: "/activity", icon: ReceiptText },
]
export function ExploreDiscovery({ holdings }: { holdings: ReactNode }) {
  const { quotes, instruments, loading } = useStox(),
    params = useSearchParams(),
    router = useRouter()
  const [pending, startTransition] = useTransition(),
    [expanded, setExpanded] = useState(false)
  const [recent, setRecent] = useState<Instrument[]>([])
  useEffect(() => {
    const refresh = () => setRecent(readRecent())
    queueMicrotask(refresh)
    window.addEventListener("storage", refresh)
    window.addEventListener("stox:recently-viewed", refresh)
    return () => {
      window.removeEventListener("storage", refresh)
      window.removeEventListener("stox:recently-viewed", refresh)
    }
  }, [])
  const preset = ["gainers", "losers", "volume"].includes(
    params.get("sort") ?? ""
  )
    ? params.get("sort")!
    : "gainers"
  const universe = isUniverse(params.get("universe") ?? "")
    ? params.get("universe")!
    : "nifty100"
  const select = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    next.set(key, value)
    startTransition(() => router.replace(`/?${next}`, { scroll: false }))
  }
  const rankings = useRankingDiscovery(universe, preset)
  const screen = { ...rankings, data: rankings.data?.movers ?? null }
  const active = { ...rankings, data: rankings.data?.active ?? null }
  const etfs = { ...rankings, data: rankings.data?.etfs ?? null }
  const news = useRemote<DiscoveryResult<NewsArticle>>(
    "/api/market?type=news",
    0,
    300000
  )
  const mtf = useRemote<DiscoveryResult<MtfStock>>(
    "/api/market?type=mtf",
    0,
    60000
  )
  const sectors = useRemote<DiscoveryResult<SectorTrend>>(
    "/api/market?type=sectors",
    0,
    MARKET.snapshotPollMs
  )
  const movers = (screen.data?.data ?? []).slice(0, 6)
  const stocks = (active.data?.data ?? [])
    .filter((i) => i.kind === "equity" || i.kind === "reit")
    .slice(0, 4)
  const funds = (etfs.data?.data ?? [])
    .filter((i) => i.kind === "etf")
    .slice(0, 4)
  useMarketKeys([
    ...INDEX_KEYS,
    ...recent.map((i) => i.key),
    ...stocks.map((i) => i.key),
    ...funds.map((i) => i.key),
  ])
  const publication = rankings.data?.status
  const now = useClock()
  const delayed =
    rankings.status?.session === "open" &&
    (!publication?.publishedAt ||
      now - Date.parse(publication.publishedAt) > 60000)
  const snapshot = (at: string | null | undefined) => (
    <p className="text-xs text-muted-foreground">
      {rankings.status?.session === "closed"
        ? "Market closed · Latest session refresh"
        : publication?.serving
          ? "Updates every 30 seconds"
          : "Snapshot rankings"}{" "}
      · As of {stamp(at)}
      {publication?.startedAt && publication.collectedAt && (
        <span className="block">
          Collected {stamp(publication.startedAt)}–
          {stamp(publication.collectedAt)}
        </span>
      )}
      {delayed && (
        <span className="block" role="status">
          Rankings are delayed. The latest market refresh has not been published
          yet.
        </span>
      )}
    </p>
  )
  return (
    <div
      className="explore-page flex min-w-0 flex-col gap-6"
      data-ranking-generation={publication?.generationId}
      data-ranking-scope={`${universe}:${preset}`}
    >
      <Heading title="Explore" />
      <nav className="explore-index-strip" aria-label="Market indices">
        {INDEX_KEYS.map((key) => {
          const i = instruments[key],
            q = quotes[key]
          return (
            <Link
              href={stockUrl({ key })}
              key={key}
              className="explore-index-item"
            >
              <span className="font-semibold">
                {i?.symbol ?? key.split("|")[1]}
              </span>
              {loading && !q ? (
                <Skeleton className="h-5 w-24" />
              ) : (
                <>
                  <span className="tabular-nums">
                    {formatMarketValue(q?.price, "index")}
                  </span>
                  <MarketChange
                    amount={q?.change}
                    percentage={q?.changePct}
                    unit="index"
                  />
                </>
              )}
            </Link>
          )
        })}
      </nav>
      <div className="explore-workspace">
        <aside className="explore-holdings" aria-label="Your investments">
          {holdings}
        </aside>
        <div className="explore-main flex min-w-0 flex-col gap-8">
          {recent.length > 0 && (
            <Section title="Recently viewed">
              <div className="explore-recent-strip">
                {recent.map((i) => (
                  <Link
                    key={i.key}
                    href={stockUrl(i)}
                    className="explore-recent-item"
                  >
                    <Mark i={i} />
                    <span className="truncate text-xs font-medium">
                      {i.symbol}
                    </span>
                    <Change value={quotes[i.key]?.changePct} />
                  </Link>
                ))}
              </div>
            </Section>
          )}
          <Section
            title="Most active stocks"
            action={
              <SeeAll href="/screener?companies=true&universe=all&sort=volume">
                See all stocks
              </SeeAll>
            }
          >
            <ResourceState resource={active} empty={!stocks.length} />
            {!!stocks.length && <StockCards list={stocks} />}
            {active.data && snapshot(active.data.coverage.snapshotAt)}
            <p className="text-xs text-muted-foreground">
              Ranked by exchange trading volume.
            </p>
          </Section>
          <Section
            title="Top movers today"
            action={<SeeAll href="/screener">Open screener</SeeAll>}
          >
            <div className="explore-discovery-controls flex flex-wrap items-center justify-between gap-3">
              <ToggleGroup
                value={[preset]}
                disabled={pending}
                aria-label="Discovery preset"
                onValueChange={(values) => {
                  if (values[0]) select("sort", String(values[0]))
                }}
              >
                <ToggleGroupItem value="gainers">Gainers</ToggleGroupItem>
                <ToggleGroupItem value="losers">Losers</ToggleGroupItem>
                <ToggleGroupItem value="volume">Active</ToggleGroupItem>
              </ToggleGroup>
              <MarketSelect
                aria-label="Stock group"
                value={universe}
                disabled={pending}
                onValueChange={(value) => select("universe", value)}
              >
                {Object.entries(UNIVERSES).map(([id, label]) => (
                  <MarketOption key={id} value={id}>
                    {label}
                  </MarketOption>
                ))}
              </MarketSelect>
            </div>
            {screen.data && snapshot(screen.data.coverage.snapshotAt)}
            {screen.data?.ranking?.coverage && (
              <p className="text-xs text-muted-foreground">
                {screen.data.ranking.coverage.resolvedCount} supported
                {screen.data.ranking.coverage.officialCount != null
                  ? ` of ${screen.data.ranking.coverage.officialCount} official members`
                  : " companies"}{" "}
                · {screen.data.ranking.coverage.pricedCount} priced
                {!!screen.data.ranking.coverage.missingISINs.length &&
                  ` · Unresolved: ${screen.data.ranking.coverage.missingISINs.join(", ")}`}
              </p>
            )}
            <ResourceState resource={screen} table />
            {!screen.loading &&
              !screen.data &&
              rankings.status &&
              !rankings.status.generationId && (
                <NoData>No published market refresh is available yet.</NoData>
              )}
            {!screen.loading && screen.data && (
              <>
                <div
                  className="explore-movers"
                  role="region"
                  aria-label="Top movers table"
                  tabIndex={0}
                >
                  <StockTable
                    quoteMode="generation"
                    layout="explore"
                    list={movers}
                    sparkline={(i, direction) => (
                      <ExploreSparkline
                        instrument={i.key}
                        direction={direction}
                      />
                    )}
                    emptyAction={
                      <Button
                        onClick={() =>
                          startTransition(() =>
                            router.replace("/?universe=all&sort=volume", {
                              scroll: false,
                            })
                          )
                        }
                      >
                        Reset filters
                      </Button>
                    }
                  />
                </div>
                <CoverageNote coverage={screen.data.coverage} />
              </>
            )}
            <SeeAll
              href={`/screener?sort=${preset}&universe=${universe}&companies=true`}
            >
              View all matching listings
            </SeeAll>
          </Section>
          <Section title="MTF-eligible stocks">
            <p className="text-xs text-muted-foreground">
              Upstox smartlist ranked by margin saved. For research only; MTF
              trading is unavailable in Stox.
            </p>
            <ResourceState resource={mtf} empty={!mtf.data?.data.length} />
            {mtf.data && (
              <>
                <div className="explore-card-grid">
                  {mtf.data.data.map((row) => (
                    <Link
                      href={stockUrl(row.instrument)}
                      key={row.instrument.key}
                      className="explore-stock-card"
                    >
                      <Card size="sm">
                        <CardHeader>
                          <Mark i={row.instrument} />
                          <CardTitle>
                            {displayName(row.instrument.name)}
                          </CardTitle>
                          <p className="text-xs text-muted-foreground">
                            {row.instrument.symbol} · {row.instrument.exchange}
                          </p>
                        </CardHeader>
                        <CardContent>
                          <p className="font-semibold tabular-nums">
                            {money(row.price)}
                          </p>
                          <Change value={row.changePct} />
                          <p className="mt-2 text-xs text-muted-foreground">
                            Margin saved: {money(row.marginSaved)}
                          </p>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
                <Freshness value={mtf.data} />
              </>
            )}
          </Section>
          <Section
            title="Sector trends"
            action={
              sectors.data?.data.length ? (
                <Sheet>
                  <SheetTrigger render={<Button variant="ghost" size="sm" />}>
                    See all sectors
                  </SheetTrigger>
                  <SheetContent className="overflow-y-auto">
                    <SheetHeader>
                      <SheetTitle>All sectors</SheetTitle>
                      <SheetDescription>
                        Equal-weight average daily change of priced companies in
                        the latest published snapshot.
                      </SheetDescription>
                    </SheetHeader>
                    <div className="px-4">
                      <SectorRows rows={sectors.data.data} />
                    </div>
                  </SheetContent>
                </Sheet>
              ) : undefined
            }
          >
            <ResourceState
              resource={sectors}
              empty={!sectors.data?.data.length}
            />
            {sectors.data && (
              <>
                {!!sectors.data.data.length && (
                  <div className="explore-sector-table">
                    <SectorRows rows={sectors.data.data.slice(0, 6)} />
                  </div>
                )}
                <Freshness value={sectors.data} />
                <p className="text-xs text-muted-foreground">
                  Equal-weight average of priced companies. Each company is
                  counted once; missing changes are excluded.
                </p>
              </>
            )}
          </Section>
          <Section
            title="Most active ETFs"
            action={
              <SeeAll href="/screener?kind=etf&sort=volume">
                See all ETFs
              </SeeAll>
            }
          >
            <ResourceState resource={etfs} empty={!funds.length} />
            {!!funds.length && <StockCards list={funds} />}
            {etfs.data && snapshot(etfs.data.coverage.snapshotAt)}
          </Section>
          <Section title="Stocks in the news">
            <ResourceState resource={news} empty={!news.data?.data.length} />
            {news.data && (
              <>
                <div className="explore-news-grid">
                  {news.data.data.slice(0, expanded ? 20 : 4).map((article) => (
                    <Card size="sm" key={article.url}>
                      <CardHeader>
                        <div className="flex flex-wrap gap-2">
                          {article.instruments.map((key) => (
                            <Link
                              key={key}
                              href={stockUrl({ key })}
                              className="text-xs text-primary"
                            >
                              {article.companies?.find((i) => i.key === key)
                                ?.symbol ??
                                instruments[key]?.symbol ??
                                key}
                            </Link>
                          ))}
                        </div>
                        <CardTitle>
                          <a
                            href={article.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {article.headline}
                            <span className="sr-only">
                              {" "}
                              (opens in a new tab)
                            </span>
                          </a>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-3">
                        <p className="line-clamp-3 text-xs text-muted-foreground">
                          {article.summary}
                        </p>
                        <time
                          className="text-xs text-muted-foreground"
                          dateTime={article.publishedAt}
                        >
                          {stamp(article.publishedAt)}
                        </time>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                {news.data.data.length > 4 && (
                  <Button
                    variant="ghost"
                    onClick={() => setExpanded((value) => !value)}
                    aria-expanded={expanded}
                  >
                    {expanded ? "Show fewer articles" : "See more news"}
                  </Button>
                )}
                <Freshness value={news.data} />
              </>
            )}
          </Section>
        </div>
        <aside className="explore-tools" aria-label="Products and tools">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Products &amp; tools</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              {tools.map(({ label, href, icon: Icon }) => (
                <Button
                  key={label}
                  variant="ghost"
                  className="justify-start"
                  role="link"
                  nativeButton={false}
                  render={<Link href={href} />}
                >
                  <Icon data-icon="inline-start" />
                  {label}
                </Button>
              ))}
              <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                <Compass className="size-4" aria-hidden="true" />
                Indian stocks and ETFs
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  )
}
