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
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useLiveFeed } from "@/hooks/use-live-feed"
import { useRemote } from "@/hooks/use-remote"
import { mergeMinuteCandles } from "@/lib/stox/candles"
import { type Fundamentals, type Instrument } from "@/lib/stox/catalogue"
import {
  CHART_RANGES,
  CHART_INTERVALS,
  marketDate,
  type ChartRange,
} from "@/lib/stox/chart-history"
import { money, percent } from "@/lib/stox/domain"
import {
  formatInstrumentValue,
  formatMarketChange,
} from "@/lib/stox/market-format"
import { isCurrentQuote } from "@/lib/stox/quote-freshness"
import { cn } from "@/lib/utils"
import {
  Bookmark,
  CandlestickChart,
  ChartNoAxesCombined,
  ChevronRight,
} from "lucide-react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import { useChartHistory } from "@/hooks/use-chart-history"
import { chartResources, chartKey } from "@/lib/stox/chart-resource"
import { readMarketCache, writeMarketCache } from "@/lib/stox/market-storage"
import { MarketOption, MarketSelect } from "./market-select"
import { useMarketKeys, useStox } from "./provider"
import {
  Change,
  ErrorBox,
  LinkButton,
  Loading,
  Mark,
  number,
  stamp,
  useClock,
} from "./ui-patterns"

const loadCandleChart = () =>
  import("./candle-chart").then((module) => module.CandleChart)
export const CandleChart = dynamic(loadCandleChart, {
  ssr: false,
  loading: () => (
    <Skeleton
      role="status"
      aria-label="Loading price chart"
      className="h-[360px] w-full sm:h-[500px]"
    />
  ),
})

export function StockResolver({
  value,
  initial,
}: {
  value: string
  initial?: Instrument
}) {
  const [cachedInstrument, setCachedInstrument] = useState<Instrument | null>(
    null
  )
  useEffect(() => {
    let active = true
    void loadCandleChart().catch(() => {})
    if (/^(NSE|BSE)_(EQ|INDEX)\|/.test(value))
      void chartResources.load({
        instrument: value,
        range: "1D",
        interval: "1",
      })
    void readMarketCache(`instrument:${value}`).then((stored) => {
      const i = stored as Instrument | undefined
      if (
        active &&
        i?.key === value &&
        ["equity", "index", "etf"].includes(i.kind) &&
        typeof i.name === "string" &&
        ["NSE", "BSE"].includes(i.exchange)
      )
        setCachedInstrument(i)
    })
    return () => {
      active = false
    }
  }, [value])
  const remote = useRemote<{ data: Instrument }>(
    `/api/market?type=instrument&key=${encodeURIComponent(value)}&metadataOnly=true`
  )
  const i =
    remote.data?.data ??
    initial ??
    (cachedInstrument?.key === value ? cachedInstrument : null)
  useEffect(() => {
    if (remote.data?.data)
      void writeMarketCache(
        `instrument:${remote.data.data.key}`,
        "instrument",
        remote.data.data
      )
  }, [remote.data])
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

export function StockPage({ instrument: i }: { instrument: Instrument }) {
  const { quotes, watch, account, notify } = useStox(),
    q = quotes[i.key],
    now = useClock()
  const [requestedRange, setRange] = useState<ChartRange>("1D"),
    [interval, setIntervalValue] = useState("5"),
    [line, setLine] = useState(true),
    [showVolume, setShowVolume] = useState(false),
    [side, setSide] = useState<"buy" | "sell" | null>(null)
  const live = useLiveFeed([i.key])
  const requestedResolution =
    requestedRange === "1D"
      ? line
        ? "1"
        : interval
      : CHART_INTERVALS[requestedRange].interval
  const chart = useChartHistory(
    { instrument: i.key, range: requestedRange, interval: requestedResolution },
    live.epoch
  )
  const chartData = chart.displayed?.data
  const range = chart.displayed?.request.range ?? requestedRange
  const resolution = chart.displayed?.request.interval ?? requestedResolution
  const pending =
    !!chart.displayed &&
    chartKey(chart.displayed.request) !== chartKey(chart.requested.request)
  const warmTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const selectionStarted = useRef(0)
  useEffect(() => {
    if (chartData && !pending && selectionStarted.current) {
      performance.measure("stox:chart-selection", {
        start: selectionStarted.current,
        duration: performance.now() - selectionStarted.current,
        detail: { instrument: i.key, range },
      })
      selectionStarted.current = 0
    }
  }, [chartData, pending, i.key, range])
  useEffect(() => () => clearTimeout(warmTimer.current), [])
  function warmRange(r: ChartRange) {
    clearTimeout(warmTimer.current)
    warmTimer.current = setTimeout(() => {
      void chartResources.load(
        {
          instrument: i.key,
          range: r,
          interval:
            r === "1D" ? (line ? "1" : interval) : CHART_INTERVALS[r].interval,
        },
        false,
        true
      )
    }, 150)
  }
  const research = useRemote<{
    data: Instrument
    fundamentals: Fundamentals | null
  }>(`/api/market?type=instrument&key=${encodeURIComponent(i.key)}`)
  useMarketKeys([i.key])
  const f = research.data?.fundamentals,
    saved = account?.watchlist.includes(i.key),
    researchOnly =
      i.kind === "index" || i.lotSize !== 1 || i.status !== "active"
  const historicalCandles = chartData?.data
  const chartSessions = chartData?.sessions
  const liveCandles = live.candles?.[i.key]
  const candles = useMemo(
    () =>
      range === "1D"
        ? mergeMinuteCandles(
            historicalCandles ?? [],
            liveCandles ?? [],
            Number(resolution),
            chartSessions ?? []
          )
        : (historicalCandles ?? []),
    [range, historicalCandles, liveCandles, resolution, chartSessions]
  )
  const sessionDate =
    range === "1D" && candles.length
      ? marketDate(candles.at(-1)!.time)
      : chartData?.sessionDate
  const today = marketDate(new Date())
  const previousClose =
    range === "1D" && sessionDate === today ? q?.close : null
  const rangeStart =
    previousClose ?? candles[0]?.rangeStartClose ?? candles[0]?.close
  const rangeEnd = candles.at(-1)?.close
  const rangeChange =
    rangeStart != null && rangeEnd != null ? rangeEnd - rangeStart : null
  const isIndex = i.kind === "index"
  const value = (price: number | null | undefined) =>
    formatInstrumentValue(price, i.kind)
  const ChartPanel = isIndex ? "section" : Card
  const ChartHeader = isIndex ? "div" : CardHeader
  const ChartContent = isIndex ? "div" : CardContent
  const ChartFooter = isIndex ? "div" : CardFooter
  return (
    <div
      className="stock-research flex flex-col gap-7"
      data-testid={isIndex ? "index-detail" : "stock-detail"}
    >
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
            {isIndex && (
              <div
                className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-2"
                aria-label="Index quote"
              >
                <p className="text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">
                  {value(q?.price)}
                </p>
                <span
                  className={cn(
                    "text-sm font-medium tabular-nums",
                    q?.change != null &&
                      (q.change >= 0 ? "chart-gain" : "chart-loss")
                  )}
                >
                  {formatMarketChange(q?.change, "index")} (
                  {percent(q?.changePct)})
                </span>
                <span className="text-sm text-muted-foreground">1D</span>
              </div>
            )}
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
      <div
        className={cn(
          "grid items-start gap-6",
          !isIndex && "lg:grid-cols-[minmax(0,1fr)_300px]"
        )}
      >
        <div className="flex min-w-0 flex-col gap-6">
          <ChartPanel
            className={cn(
              "stock-chart-panel",
              isIndex && "index-chart-panel flex min-w-0 flex-col gap-5"
            )}
            aria-label={isIndex ? "Index history" : undefined}
          >
            <ChartHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  {!isIndex && (
                    <>
                      <p className="text-4xl font-semibold tracking-tight tabular-nums">
                        {value(q?.price)}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <Change value={q?.changePct} />
                        <span className="text-xs text-muted-foreground">
                          {value(q?.change)} today
                        </span>
                      </div>
                    </>
                  )}
                  {(!isIndex || range !== "1D") &&
                    rangeChange != null &&
                    rangeStart != null &&
                    rangeStart !== 0 && (
                      <p
                        className={cn(
                          "mt-2 text-xs tabular-nums",
                          rangeChange >= 0 ? "chart-gain" : "chart-loss"
                        )}
                      >
                        {formatMarketChange(
                          rangeChange,
                          isIndex ? "index" : "currency"
                        )}{" "}
                        ({((rangeChange / rangeStart) * 100).toFixed(2)}%) ·{" "}
                        {range === "1D" ? "Session" : range}
                      </p>
                    )}
                </div>
                <Badge variant="outline">
                  {q?.cached
                    ? "Cached quote"
                    : live.state === "Live"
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
            </ChartHeader>
            <ChartContent>
              {(pending ||
                chart.requested.refreshing ||
                chart.displayed?.cached) && (
                <p role="status" className="mb-3 text-xs text-muted-foreground">
                  {pending
                    ? chart.requested.error
                      ? `Showing ${range} · ${requestedRange} unavailable`
                      : `Showing ${range} · Loading ${requestedRange}…`
                    : chartData
                      ? chart.requested.refreshing
                        ? `${chart.displayed?.cached ? "Cached · " : ""}Refreshing…`
                        : "Cached"
                      : "Loading chart…"}
                  {chartData &&
                    ` · Updated ${stamp(chartData.cacheUpdatedAt ?? new Date(chart.displayed!.receivedAt).toISOString())}`}
                </p>
              )}
              <ErrorBox
                message={
                  chart.requested.error
                    ? `${requestedRange}: ${chart.requested.error}`
                    : ""
                }
                retry={chart.retry}
              />
              {!chartData && !chart.requested.error ? (
                <Skeleton
                  role="status"
                  aria-label="Loading chart"
                  className="h-[360px] w-full sm:h-[500px]"
                />
              ) : candles.length ? (
                <CandleChart
                  key={`${i.key}:${range}:${resolution}:${line}:${showVolume}`}
                  candles={candles}
                  line={line}
                  volume={showVolume && i.kind !== "index"}
                  previousClose={previousClose}
                  intraday={range === "1D"}
                  range={range}
                  unit={isIndex ? "index" : "currency"}
                />
              ) : !chart.requested.error ? (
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
            </ChartContent>
            <ChartFooter className="flex flex-wrap items-center justify-between gap-4">
              <div className="w-full overflow-x-auto pb-1">
                <ToggleGroup
                  className="chart-ranges"
                  value={[range]}
                  onValueChange={(v) => {
                    if (v[0]) {
                      selectionStarted.current = performance.now()
                      setRange(v[0] as ChartRange)
                    }
                  }}
                  aria-label="Chart time range"
                  variant="outline"
                  spacing={2}
                >
                  {CHART_RANGES.map((r) => (
                    <ToggleGroupItem
                      key={r}
                      value={r}
                      data-testid={`chart-range-${r}`}
                      onClick={() => {
                        if (pending && r === range) setRange(r)
                      }}
                      className="rounded-full"
                      data-pending={
                        pending &&
                        !chart.requested.error &&
                        requestedRange === r
                          ? "true"
                          : undefined
                      }
                      aria-label={
                        pending &&
                        !chart.requested.error &&
                        requestedRange === r
                          ? `${r} loading`
                          : r
                      }
                      onPointerEnter={() => warmRange(r)}
                      onFocus={() => warmRange(r)}
                      onPointerLeave={() => clearTimeout(warmTimer.current)}
                      onBlur={() => clearTimeout(warmTimer.current)}
                    >
                      {pending &&
                        !chart.requested.error &&
                        requestedRange === r && (
                          <Spinner
                            data-icon="inline-start"
                            aria-hidden="true"
                          />
                        )}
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
                  <MarketSelect
                    aria-label="Candle interval"
                    value={resolution}
                    onValueChange={(value) => setIntervalValue(value)}
                  >
                    {["1", "5", "15", "60"].map((v) => (
                      <MarketOption key={v} value={v}>
                        {v} min
                      </MarketOption>
                    ))}
                  </MarketSelect>
                )}
              </div>
              {i.kind !== "index" && (
                <Field orientation="horizontal" className="w-auto">
                  <Checkbox
                    id="chart-volume"
                    checked={showVolume}
                    onCheckedChange={setShowVolume}
                  />
                  <FieldLabel htmlFor="chart-volume">Volume</FieldLabel>
                </Field>
              )}
            </ChartFooter>
          </ChartPanel>
          <Card>
            <CardHeader>
              <CardTitle>Market snapshot</CardTitle>
              <CardDescription>
                Missing fields remain unavailable, never zero.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-6 sm:grid-cols-3">
              {[
                ["Open", value(q?.open)],
                ["High", value(q?.high)],
                ["Low", value(q?.low)],
                ["Previous close", value(q?.close)],
                ["Volume", number(q?.volume)],
                ["52-week high", value(q?.weekHigh)],
                ["52-week low", value(q?.weekLow)],
              ].map(([label, v]) => (
                <div key={label}>
                  <p className="mb-2 text-xs text-muted-foreground">{label}</p>
                  <p className="font-medium tabular-nums">{v}</p>
                </div>
              ))}
            </CardContent>
          </Card>
          {isIndex ? (
            <ListingDetails instrument={i} />
          ) : (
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
                          <p className="text-xs text-muted-foreground">
                            {label}
                          </p>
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
          )}
        </div>
        {!isIndex && (
          <aside className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6">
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
                    variant="buy"
                    className="flex-1"
                    disabled={researchOnly}
                    onClick={() => setSide("buy")}
                  >
                    Paper buy
                  </Button>
                  <Button
                    variant="sell"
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
            <ListingDetails instrument={i} />
          </aside>
        )}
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

function ListingDetails({ instrument: i }: { instrument: Instrument }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {i.kind === "index" ? "Index details" : "Listing details"}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-xs">
        <p>Exchange: {i.exchange}</p>
        <p>Classification: {i.classification}</p>
        {i.kind !== "index" && <p>Lot size: {i.lotSize || "Unavailable"}</p>}
        <p>Status: {i.status}</p>
        <p className="text-muted-foreground">Catalogue {stamp(i.importedAt)}</p>
      </CardContent>
    </Card>
  )
}

export function TradeDialog({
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
  const quantityInvalid = !Number.isSafeInteger(qty) || qty < 1 || qty > 100000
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
              <Field data-invalid={quantityInvalid}>
                <FieldLabel htmlFor="quantity">Number of shares</FieldLabel>
                <Input
                  id="quantity"
                  name="quantity"
                  inputMode="numeric"
                  type="number"
                  step="1"
                  min="1"
                  max="100000"
                  required
                  disabled={pending}
                  aria-invalid={quantityInvalid}
                  aria-describedby="quantity-description"
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(e.target.value)
                    id.current = null
                  }}
                />
                <FieldDescription id="quantity-description">
                  {side === "sell"
                    ? `${account.holdings.find((h) => h.key === i.key)?.quantity ?? 0} shares owned on ${i.exchange}`
                    : `${money(account.cashPaise / 100)} virtual cash available`}
                </FieldDescription>
                {quantityInvalid && (
                  <FieldDescription role="alert">
                    Enter a whole number between 1 and 1,00,000.
                  </FieldDescription>
                )}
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
                variant={side === "sell" ? "sell" : "buy"}
                disabled={
                  pending ||
                  !canExecute ||
                  !Number.isSafeInteger(qty) ||
                  qty < 1 ||
                  qty > 100000
                }
              >
                {pending && <Spinner data-icon="inline-start" />}
                {pending ? "Submitting…" : `Confirm paper ${side}`}
              </Button>
            </FieldGroup>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
