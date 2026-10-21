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
  type UTCTimestamp,
} from "lightweight-charts"
import { money } from "@/lib/stox/domain"
import type { Candle } from "@/lib/stox/candles"
import { chartUpdate } from "@/lib/stox/chart-update"

export const CandleChart = memo(function CandleChart({
  candles,
  line,
  volume = false,
  previousClose,
  intraday = true,
}: {
  candles: Candle[]
  line: boolean
  volume?: boolean
  previousClose?: number | null
  intraday?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const update = useRef<((rows: Candle[]) => void) | null>(null)
  const { resolvedTheme } = useTheme()
  const [hover, setHover] = useState<Candle | null>(null)
  const candlesByTime = useMemo(
    () => new Map(candles.map((candle) => [candle.time, candle])),
    [candles]
  )
  const selected =
    (hover && candlesByTime.get(hover.time)) || candles.at(-1)

  useEffect(() => {
    if (!host.current) return
    const style = getComputedStyle(host.current)
    const positive = style.getPropertyValue("--positive").trim() || "#18b887"
    const negative = style.getPropertyValue("--negative").trim() || "#ef6262"
    const subtle = style.getPropertyValue("--muted-foreground").trim()
    const chart = createChart(host.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: subtle,
        attributionLogo: true,
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: {
        visible: false,
        scaleMargins: { top: 0.12, bottom: volume ? 0.24 : 0.08 },
      },
      timeScale: {
        visible: false,
        timeVisible: intraday,
        rightOffset: 2,
        fixLeftEdge: true,
        fixRightEdge: true,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: subtle,
          style: LineStyle.Dashed,
          labelVisible: false,
        },
        horzLine: { visible: false, labelVisible: false },
      },
      localization: {
        locale: "en-IN",
        priceFormatter: (price: number) => money(price),
      },
      handleScroll: { vertTouchDrag: false },
    })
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
    if (intraday && previousClose != null) {
      series.createPriceLine({
        price: previousClose,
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
    chart.subscribeCrosshairMove((event) => {
      setHover(
        event.point && event.time
          ? (lookup.get(Number(event.time)) ?? null)
          : null
      )
    })
    let fitted = false
    let previous: Candle[] = []
    update.current = (next) => {
      if (line)
        series.applyOptions({
          color:
            (next.at(-1)?.close ?? 0) >= (previousClose ?? next[0]?.close ?? 0)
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
      if (change.replace) {
        const rows = next.map(toRow)
        lookup = new Map(rows.map((row, n) => [row.time, next[n]]))
        series.setData(rows)
        histogram?.setData(
          rows.filter((row) => row.volume != null).map(volumeRow)
        )
      } else {
        for (const candle of change.changed) {
          const row = toRow(candle)
          lookup.set(row.time, candle)
          series.update(row)
          histogram?.update(
            row.volume == null ? { time: row.time } : volumeRow(row)
          )
        }
      }
      if (!fitted && next.length) {
        chart.timeScale().fitContent()
        fitted = true
      }
    }
    return () => {
      update.current = null
      chart.remove()
    }
  }, [line, volume, resolvedTheme, previousClose, intraday])

  useEffect(() => {
    update.current?.(candles)
  }, [candles, line, volume, resolvedTheme, previousClose, intraday])

  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex min-h-10 flex-wrap items-center justify-between gap-x-5 gap-y-1 text-xs tabular-nums"
        aria-label="Chart values"
      >
        <div className="flex flex-wrap items-center gap-4">
          {selected &&
            (line ? (
              <span className="text-base font-medium">
                {money(selected.close)}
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
                    {money(value)}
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
            {new Date(selected.time).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
              day: "numeric",
              month: "short",
              year: "numeric",
              ...(intraday ? { hour: "2-digit", minute: "2-digit" } : {}),
            })}
            {intraday ? " IST" : ""}
          </span>
        )}
      </div>
      <div
        ref={host}
        role="img"
        aria-label={`${line ? "Line" : "Candlestick"} price chart, ${candles.length} candles. Zoom and drag to explore.`}
        className="h-[300px] w-full sm:h-[440px]"
      />
      <p className="text-[10px] text-muted-foreground">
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
