"use client"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useLiveFeed } from "@/hooks/use-live-feed"
import { useRemote } from "@/hooks/use-remote"
import {
  INDEX_KEYS,
  stockUrl,
  type PageResult,
  type ScreenRow,
} from "@/lib/stox/catalogue"
import { analytics, money } from "@/lib/stox/domain"
import { formatMarketValue } from "@/lib/stox/market-format"
import { MARKET } from "@/lib/stox/market-config"
import { UNIVERSES, isUniverse } from "@/lib/stox/universes"
import { ArrowRight, ChevronRight, Search } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { MarketOption, MarketSelect } from "./market-select"
import { useMarketKeys, useStox } from "./provider"
import {
  Change,
  CoverageNote,
  ErrorBox,
  Heading,
  LinkButton,
  Loading,
  StockTable,
  number,
  stamp,
} from "./ui-patterns"

export function ExplorePage({ openSearch }: { openSearch: () => void }) {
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
      <div className="explore-hero flex flex-wrap items-end justify-between gap-5">
        <Heading
          eyebrow="NSE & BSE"
          title="Explore the market"
          description="Discover companies, follow prices, and build your paper portfolio."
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
              <Card className="index-card">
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
                        {formatMarketValue(q?.price, "index")}
                      </span>
                      <Change value={q?.changePct} />
                    </div>
                  )}
                  <p className="mt-3 text-[10px] text-muted-foreground">
                    {q?.cached ? "Cached · " : ""}Observation: {stamp(q?.asOf)}
                  </p>
                </CardContent>
              </Card>
            </Link>
          )
        })}
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-7">
          <section className="research-callout flex flex-wrap items-center justify-between gap-5 border p-6">
            <div className="max-w-md">
              <h2 className="section-heading">Find your next idea</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Explore stocks and ETFs by price, activity, and company ratios.
              </p>
            </div>
            <LinkButton href="/screener" outline>
              Open the screener
              <ArrowRight data-icon="inline-end" />
            </LinkButton>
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
              <MarketSelect
                aria-label="Stock group"
                value={universe}
                onValueChange={(value) => select("universe", value)}
              >
                {Object.entries(UNIVERSES).map(([id, label]) => (
                  <MarketOption key={id} value={id}>
                    {label}
                  </MarketOption>
                ))}
              </MarketSelect>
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
        <aside className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6">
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

export function PortfolioPeek() {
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
