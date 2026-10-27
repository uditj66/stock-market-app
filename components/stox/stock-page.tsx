"use client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldLabel } from "@/components/ui/field"
import { OrderEntry } from "./order-panel"
import {
  ListingDetails,
  MarketSnapshot,
  StockAbout,
  StockFundamentals,
} from "./stock-insights"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useLiveFeed } from "@/hooks/use-live-feed"
import { useRemote } from "@/hooks/use-remote"
import {
  chartBaseline,
  chartChange,
  chartDate,
} from "@/lib/stox/chart-inspection"
import type { Candle } from "@/lib/stox/candles"
import { formatMarketChange } from "@/lib/stox/market-format"
import { mergeMinuteCandles } from "@/lib/stox/candles"
import { type Fundamentals, type Instrument } from "@/lib/stox/catalogue"
import {
  CHART_RANGES,
  CHART_INTERVALS,
  marketDate,
  type ChartRange,
} from "@/lib/stox/chart-history"
import { formatInstrumentValue } from "@/lib/stox/market-format"
import { displayName } from "@/lib/stox/format"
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useChartHistory } from "@/hooks/use-chart-history"
import { chartResources, chartKey } from "@/lib/stox/chart-resource"
import { readMarketCache, writeMarketCache } from "@/lib/stox/market-storage"
import { rememberInstrument } from "@/lib/stox/recently-viewed"
import { MarketOption, MarketSelect } from "./market-select"
import { useMarketKeys, useStox } from "./provider"
import { ErrorBox, Loading, Mark, stamp, useClock } from "./ui-patterns"
const loadCandleChart = () =>
  import("./candle-chart").then((module) => module.CandleChart)
export const CandleChart = dynamic(loadCandleChart, {
  ssr: false,
  loading: () => (
    <Skeleton
      role="status"
      aria-label="Loading price chart"
      className="stock-chart-placeholder w-full"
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
    if (remote.data?.data) {
      rememberInstrument(remote.data.data)
      void writeMarketCache(
        `instrument:${remote.data.data.key}`,
        "instrument",
        remote.data.data
      )
    }
  }, [remote.data])
  return i ? (
    <StockPage instrument={i} />
  ) : remote.loading ? (
    <Loading layout="stock" label="Loading stock research" />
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
    [showVolume, setShowVolume] = useState(false)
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
    saved = account?.watchlist.includes(i.key)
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
    range === "1D" &&
    sessionDate === today &&
    q?.asOf &&
    marketDate(q.asOf) === sessionDate
      ? q.close
      : null
  const inspectionKey = `${i.key}:${range}:${resolution}:${line}:${showVolume}`
  const [inspection, setInspection] = useState<{
    key: string
    candle: Candle | null
  } | null>(null)
  const onInspect = useCallback(
    (candle: Candle | null) => setInspection({ key: inspectionKey, candle }),
    [inspectionKey]
  )
  const inspected =
    inspection?.key === inspectionKey && inspection.candle
      ? candles.find((c) => c.time === inspection.candle?.time)
      : null
  const plotted = inspected ?? candles.at(-1)
  const baseline = chartBaseline(candles, range, previousClose)
  const performanceChange =
    plotted && baseline != null ? chartChange(plotted.close, baseline) : null
  const isIndex = i.kind === "index"
  const value = (price: number | null | undefined) =>
    formatInstrumentValue(price, i.kind)
  const ChartPanel = "section"
  const ChartHeader = "div"
  const ChartContent = "div"
  const ChartFooter = "div"
  return (
    <div
      className="stock-research flex flex-col gap-6"
      data-testid={isIndex ? "index-detail" : "stock-detail"}
    >
      <Link
        className="flex items-center gap-1 text-xs text-muted-foreground"
        href="/screener"
      >
        All listings
        <ChevronRight className="size-3" aria-hidden="true" />
        {i.symbol}
      </Link>
      <div className="stock-company-header flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <Mark i={i} />
          <div>
            <h1 className="page-heading">{displayName(i.name)}</h1>
            <p className="mt-2 text-xs text-muted-foreground">
              {i.symbol} ({i.exchange})
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          aria-pressed={saved}
          onClick={() => void watch(i.key).catch((e) => notify(e.message))}
        >
          <Bookmark
            data-icon="inline-start"
            className={saved ? "fill-primary" : ""}
          />
          {saved ? "Watching" : "Add to watchlist"}
        </Button>
      </div>
      <div
        className="stock-quote-block flex flex-col gap-2"
        aria-label={isIndex ? "Index quote" : "Stock quote"}
      >
        <p className="stock-main-price tabular-nums">{value(plotted?.close)}</p>
        <div
          className="flex items-center gap-2"
          data-testid="chart-return-summary"
        >
          <span
            className={
              performanceChange
                ? performanceChange.change < 0
                  ? "chart-loss"
                  : "chart-gain"
                : "text-muted-foreground"
            }
          >
            {performanceChange
              ? formatMarketChange(
                  performanceChange.change,
                  isIndex ? "index" : "currency",
                  performanceChange.percent
                )
              : "Return unavailable"}
          </span>
          <span className="text-xs text-muted-foreground">{range}</span>
        </div>
        <p
          className="text-xs text-muted-foreground"
          data-testid="chart-price-date"
        >
          {plotted
            ? `${inspected ? "Inspecting" : "Chart price"} · ${chartDate(plotted, range)}`
            : "Chart price unavailable"}
        </p>
        <p
          className="text-xs text-muted-foreground"
          title={`Received ${stamp(q?.receivedAt)}`}
        >
          Latest quote {value(q?.price)} ·{" "}
          {q?.cached
            ? "Cached quote"
            : live.state === "Market closed"
              ? "Market closed"
              : live.state === "Live" && isCurrentQuote(q, now)
                ? "Live"
                : q && now - Date.parse(q.receivedAt) > 60000
                  ? "Stale quote"
                  : "Latest available quote"}{" "}
          · Updated {stamp(q?.asOf)}
        </p>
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
          !isIndex && "stock-detail-grid"
        )}
      >
        <div className="flex min-w-0 flex-col gap-6">
          <ChartPanel
            className={cn(
              "stock-chart-panel flex min-w-0 flex-col gap-4",
              isIndex && "index-chart-panel flex min-w-0 flex-col gap-4"
            )}
            aria-label={isIndex ? "Index history" : "Stock history"}
          >
            <ChartHeader>
              {sessionDate && sessionDate !== today && (
                <p className="text-xs text-muted-foreground">
                  Showing last available session ·{" "}
                  {new Date(`${sessionDate}T12:00:00+05:30`).toLocaleDateString(
                    "en-IN",
                    { day: "numeric", month: "short", year: "numeric" }
                  )}
                </p>
              )}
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
                  className="stock-chart-placeholder w-full"
                />
              ) : candles.length ? (
                <CandleChart
                  key={`${i.key}:${range}:${resolution}:${line}:${showVolume}`}
                  candles={candles}
                  line={line}
                  volume={showVolume && i.kind !== "index"}
                  previousClose={previousClose}
                  sessions={chartSessions}
                  interval={Number(resolution)}
                  onInspect={onInspect}
                  intraday={range === "1D"}
                  range={range}
                  unit={isIndex ? "index" : "currency"}
                />
              ) : !chart.requested.error ? (
                <Empty className="stock-chart-placeholder">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ChartNoAxesCombined aria-hidden="true" />
                    </EmptyMedia>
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
              <div className="chart-range-scroll overflow-x-auto pb-1">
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
          <MarketSnapshot instrument={i} quote={q} />
          {!isIndex && (
            <StockFundamentals
              instrument={i}
              fundamentals={f}
              loading={research.loading}
              error={research.error}
              retry={research.retry}
            />
          )}
          {!isIndex && (
            <StockAbout
              instrument={i}
              fundamentals={f}
              loading={research.loading}
              error={research.error}
              retry={research.retry}
            />
          )}
          <ListingDetails instrument={i} />
        </div>
        {!isIndex && i.kind !== "reit" && <OrderEntry instrument={i} />}
      </div>
    </div>
  )
}
