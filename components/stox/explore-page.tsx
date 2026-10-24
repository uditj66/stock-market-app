"use client"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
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
import { ArrowRight, ChevronRight } from "lucide-react"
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
  MarketChange,
  StockTable,
  stamp,
} from "./ui-patterns"

export function ExplorePage() {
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
      <Heading title="Explore" />
      <div className="explore-indices grid gap-4 sm:grid-cols-3">
        {INDEX_KEYS.map((key) => {
          const i = instruments[key],
            q = quotes[key]
          return (
            <Link href={stockUrl({ key })} key={key}>
              <Card size="sm" className="index-card">
                <CardHeader className="flex items-center justify-between">
                  <CardTitle className="text-sm">
                    {i?.symbol ?? key.split("|")[1]}
                  </CardTitle>
                  <ChevronRight
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                </CardHeader>
                <CardContent>
                  {loading && !q ? (
                    <div className="flex flex-col gap-1">
                      <Skeleton className="h-8 w-28" />
                      <Skeleton className="h-4 w-24" />
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <span className="text-2xl font-semibold tabular-nums">
                        {formatMarketValue(q?.price, "index")}
                      </span>
                      <MarketChange
                        amount={q?.change}
                        percentage={q?.changePct}
                        unit="index"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
            </Link>
          )
        })}
      </div>
      <div className="explore-workspace grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <section>
            <div className="mb-4">
              <div>
                <div className="flex items-center gap-4">
                  <h2 className="section-heading">Across the market</h2>
                  <Link
                    href="/screener"
                    className="explore-results-link inline-flex items-center text-sm text-primary"
                  >
                    Open screener
                    <ArrowRight
                      className="ml-1 inline size-3"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {live.state === "Live"
                    ? `Live rankings as of ${stamp(live.asOf)}`
                    : `Snapshot rankings — as of ${stamp(screen.data?.coverage.snapshotAt)}`}
                </p>
              </div>
            </div>
            <div className="explore-discovery-controls mb-4 flex flex-wrap items-center justify-between gap-3">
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
                    layout="explore"
                    emptyAction={
                      <Button
                        onClick={() =>
                          router.replace("/?universe=all&sort=volume", {
                            scroll: false,
                          })
                        }
                      >
                        Reset filters
                      </Button>
                    }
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
            <div className="mt-4">
              <Link
                className="explore-results-link inline-flex items-center gap-2 text-sm text-primary"
                href={`/screener?sort=${preset}&universe=${universe}&companies=true`}
              >
                View all matching listings
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        </div>
        <aside className="explore-portfolio-rail flex min-w-0 flex-col gap-4">
          <PortfolioPeek />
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
        <CardTitle>Portfolio</CardTitle>
      </CardHeader>
      <CardContent>
        {a ? (
          <>
            <p className="text-xs text-muted-foreground">Current value</p>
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
            Sign in to view your virtual cash and portfolio.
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
