"use client"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "next-themes"
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  TickMarkType,
  type UTCTimestamp,
  type Time,
} from "lightweight-charts"
import {
  formatMarketValue,
  formatMarketChange,
  type MarketUnit,
} from "@/lib/stox/market-format"
import { formatPercent } from "@/lib/stox/format"
import type { Candle, TradingSession } from "@/lib/stox/candles"
import { chartUpdate } from "@/lib/stox/chart-update"
import { CHART_INTERVALS, type ChartRange } from "@/lib/stox/chart-history"
import { ChartDataTable } from "./chart-data-table"
import {
  chartBaseline,
  chartChange,
  chartDate,
  sessionTimeline,
} from "@/lib/stox/chart-inspection"
const axisTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
const axisDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
})
export const CandleChart = memo(function CandleChart({
  candles,
  line,
  volume = false,
  previousClose,
  intraday = true,
  range = "1D",
  unit = "currency",
  sessions,
  interval = 1,
  onInspect,
}: {
  candles: Candle[]
  line: boolean
  volume?: boolean
  previousClose?: number | null
  intraday?: boolean
  range?: ChartRange
  unit?: MarketUnit
  sessions?: TradingSession[]
  interval?: number
  onInspect?: (candle: Candle | null) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const tooltip = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const baseline = chartBaseline(candles, range, previousClose)
  const timeline = useMemo(
    () =>
      range === "1D" ? sessionTimeline(candles, sessions ?? [], interval) : [],
    [candles, sessions, interval, range]
  )
  const timelineRef = useRef(timeline)
  timelineRef.current = timeline
  const inspectRef = useRef(onInspect)
  inspectRef.current = onInspect
  const update = useRef<((rows: Candle[]) => void) | null>(null)
  const { resolvedTheme } = useTheme()
  const [hover, setHover] = useState<Candle | null>(null)
  const candlesByTime = useMemo(
    () => new Map(candles.map((candle) => [candle.time, candle])),
    [candles]
  )
  const selected = (hover && candlesByTime.get(hover.time)) || candles.at(-1)
  useEffect(() => {
    if (!host.current) return
    const style = getComputedStyle(host.current)
    const positive = style.getPropertyValue("--chart-up").trim()
    const negative = style.getPropertyValue("--chart-down").trim()
    const subtle = style.getPropertyValue("--muted-foreground").trim()
    const chart = createChart(host.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: subtle,
        attributionLogo: false,
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: {
        visible: true,
        scaleMargins: { top: 0.12, bottom: volume ? 0.24 : 0.08 },
      },
      timeScale: {
        visible: true,
        tickMarkFormatter: (time: Time, type: TickMarkType) =>
          typeof time === "number"
            ? (type === TickMarkType.Time ||
              type === TickMarkType.TimeWithSeconds
                ? axisTime
                : axisDate
              ).format(new Date(time * 1000))
            : null,
        timeVisible: CHART_INTERVALS[range].timed,
        rightOffset: 0,
        shiftVisibleRangeOnNewBar: false,
        fixLeftEdge: true,
        // Future whitespace must remain visible beyond the last real candle.
        fixRightEdge: false,
      },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: {
          color: subtle,
          style: LineStyle.Dashed,
          labelVisible: false,
        },
        horzLine: {
          visible: true,
          labelVisible: true,
          color: subtle,
          style: LineStyle.Dashed,
        },
      },
      localization: {
        locale: "en-IN",
        timeFormatter: (time: Time) =>
          typeof time === "number"
            ? `${axisDate.format(new Date(time * 1000))}, ${axisTime.format(new Date(time * 1000))} IST`
            : "",
        priceFormatter: (price: number) => formatMarketValue(price, unit),
      },
      handleScroll: false,
      handleScale: false,
      trackingMode: { exitMode: 0 },
    })
    chart.timeScale().subscribeSizeChange(() => chart.timeScale().fitContent())
    const shared = { priceLineVisible: false, lastValueVisible: false }
    const series = line
      ? chart.addSeries(LineSeries, {
          ...shared,
          color: positive,
          lineWidth: 2,
          crosshairMarkerRadius: 4,
        })
      : chart.addSeries(CandlestickSeries, {
          ...shared,
          upColor: positive,
          downColor: negative,
          wickUpColor: positive,
          wickDownColor: negative,
          borderVisible: false,
        })
    if (baseline != null) {
      series.createPriceLine({
        price: baseline,
        color: subtle,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
      })
    }
    const histogram = volume
      ? chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "volume",
          ...shared,
        })
      : null
    histogram
      ?.priceScale()
      .applyOptions({ scaleMargins: { top: 0.83, bottom: 0 } })
    let lookup = new Map<number, Candle>()
    const changeText = (c: Candle) => {
      if (baseline == null) return "Return unavailable"
      const { change, percent } = chartChange(c.close, baseline)
      return `${formatMarketChange(change, unit)}${percent == null ? "" : ` (${formatPercent(percent)})`}`
    }
    chart.subscribeCrosshairMove((event) => {
      const c =
        event.point && event.time
          ? (lookup.get(Number(event.time)) ?? null)
          : null
      inspectRef.current?.(c)
      setHover((prior) => (prior?.time === c?.time ? prior : c))
      if (tooltip.current && marker.current) {
        tooltip.current.hidden = !c
        marker.current.hidden = !c
        if (c) {
          tooltip.current.textContent = `${formatMarketValue(c.close, unit)} | ${chartDate(c, range)} · ${changeText(c)}`
          const x =
            chart
              .timeScale()
              .timeToCoordinate(
                Math.floor(Date.parse(c.time) / 1000) as UTCTimestamp
              ) ?? 0
          const y = series.priceToCoordinate(c.close) ?? 0
          tooltip.current.style.left = `${Math.max(4, Math.min(host.current!.clientWidth - tooltip.current.offsetWidth - 4, x - tooltip.current.offsetWidth / 2))}px`
          tooltip.current.style.top = `${Math.max(30, Math.min(host.current!.clientHeight - tooltip.current.offsetHeight - 4, y - tooltip.current.offsetHeight - 18))}px`
          marker.current.style.left = `${x}px`
          marker.current.style.top = `${y}px`
          marker.current.style.background =
            baseline != null && c.close < baseline ? negative : positive
        }
      }
    })
    let previous: Candle[] = []
    let previousTimeline = ""
    update.current = (next) => {
      if (line)
        series.applyOptions({
          color:
            baseline == null
              ? subtle
              : (next.at(-1)?.close ?? baseline) >= baseline
                ? positive
                : negative,
        })
      const change = chartUpdate(previous, next)
      previous = next
      const toRow = (c: Candle) => ({
        ...c,
        time: Math.floor(Date.parse(c.time) / 1000) as UTCTimestamp,
        value: c.close,
      })
      const volumeRow = (row: ReturnType<typeof toRow>) => ({
        time: row.time,
        value: row.volume ?? 0,
        color: row.close >= row.open ? positive + "55" : negative + "55",
      })
      const timelineKey = timelineRef.current.join(",")
      const hasFutureSlots = timelineRef.current.length > 0
      const needsTimeSlot =
        hasFutureSlots &&
        change.changed.some((c) => {
          const time = Math.floor(Date.parse(c.time) / 1000)
          return !lookup.has(time) && !timelineRef.current.includes(time)
        })
      if (change.replace || timelineKey !== previousTimeline || needsTimeSlot) {
        previousTimeline = timelineKey
        const rows = next.map(toRow)
        lookup = new Map(rows.map((row, n) => [row.time, next[n]]))
        const real = new Map(rows.map((row) => [Number(row.time), row]))
        const times = [
          ...new Set([...timelineRef.current, ...real.keys()]),
        ].sort((a, b) => a - b)
        series.setData(
          times.map((time) => real.get(time) ?? { time: time as UTCTimestamp })
        )
        histogram?.setData(
          rows.filter((row) => row.volume != null).map(volumeRow)
        )
      } else {
        for (const candle of change.changed) {
          const row = toRow(candle)
          lookup.set(row.time, candle)
          series.update(row, hasFutureSlots)
          histogram?.update(
            row.volume == null ? { time: row.time } : volumeRow(row)
          )
        }
      }
      if (next.length) chart.timeScale().fitContent()
    }
    return () => {
      update.current = null
      inspectRef.current?.(null)
      chart.remove()
    }
  }, [line, volume, resolvedTheme, baseline, intraday, range, unit])
  useEffect(() => {
    update.current?.(candles)
  }, [
    candles,
    timeline,
    line,
    volume,
    resolvedTheme,
    baseline,
    intraday,
    range,
    unit,
  ])
  return (
    <div className="flex flex-col gap-3">
      {!line && (
        <div
          className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs tabular-nums"
          aria-label="Chart values"
        >
          <div className="flex flex-wrap items-center gap-4">
            {selected &&
              (line ? (
                <span className="text-base font-medium">
                  {formatMarketValue(selected.close, unit)}
                </span>
              ) : (
                (
                  [
                    ["O", selected.open],
                    ["H", selected.high],
                    ["L", selected.low],
                    ["C", selected.close],
                  ] as const
                ).map(([name, value]) => (
                  <span key={name} className="text-muted-foreground">
                    {name}{" "}
                    <span
                      className={
                        selected.close >= selected.open
                          ? "chart-gain"
                          : "chart-loss"
                      }
                    >
                      {formatMarketValue(value, unit)}
                    </span>
                  </span>
                ))
              ))}
            {volume && selected?.volume != null && (
              <span className="text-muted-foreground">
                Vol {selected.volume.toLocaleString("en-IN")}
              </span>
            )}
          </div>
          {selected && (
            <span className="text-muted-foreground">
              {chartDate(selected, range)}
            </span>
          )}
        </div>
      )}
      <div
        className="relative"
        data-testid="price-chart"
        onPointerLeave={() => {
          setHover(null)
          inspectRef.current?.(null)
          if (tooltip.current) tooltip.current.hidden = true
          if (marker.current) marker.current.hidden = true
        }}
        onTouchEnd={() => {
          setHover(null)
          inspectRef.current?.(null)
          if (tooltip.current) tooltip.current.hidden = true
          if (marker.current) marker.current.hidden = true
        }}
      >
        <div
          ref={host}
          role="img"
          aria-label={`${line ? "Line" : "Candlestick"} price chart, ${candles.length} candles. ${unit === "index" ? "Index points" : "Prices in rupees"}. Hover or touch to inspect prices. Full range shown.`}
          className="stock-chart-canvas w-full"
        />
        <div
          ref={tooltip}
          hidden
          role="tooltip"
          className="pointer-events-none absolute z-20 max-w-[calc(100%-8px)] rounded border bg-background/95 px-3 py-2 text-xs tabular-nums shadow-sm"
        />
        <div
          ref={marker}
          hidden
          data-testid="chart-marker"
          className="pointer-events-none absolute z-10 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-4 ring-current/20"
        />
      </div>
      {range === "1D" && !timeline.length && (
        <p className="text-xs text-muted-foreground">
          Session timing unavailable · Showing available prices
        </p>
      )}
      <ChartDataTable candles={candles} unit={unit} resetKey={range} />
      <span className="text-xs text-muted-foreground">
        {unit === "index" && "Index points · "}
        {range === "1D" ? "Intraday" : CHART_INTERVALS[range].label} closing
        prices
      </span>
      <p className="text-xs text-muted-foreground">
        Charts by{" "}
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          TradingView Lightweight Charts™
        </a>
        {" · Copyright © 2025 TradingView, Inc."}
      </p>
    </div>
  )
})
