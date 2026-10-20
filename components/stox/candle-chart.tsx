"use client"
import { useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  type UTCTimestamp,
} from "lightweight-charts"
import { money } from "@/lib/stox/domain"
import type { Candle } from "@/lib/stox/candles"
import { chartUpdate } from "@/lib/stox/chart-update"

export function CandleChart({
  candles,
  line,
  index = false,
}: {
  candles: Candle[]
  line: boolean
  index?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const update = useRef<((rows: Candle[]) => void) | null>(null)
  const { resolvedTheme } = useTheme()
  const [legend, setLegend] = useState("")
  useEffect(() => {
    if (!host.current) return
    const style = getComputedStyle(host.current)
    function rgb(value: string) {
      const canvas = document.createElement("canvas"),
        context = canvas.getContext("2d")!
      canvas.width = canvas.height = 1
      context.fillStyle = value
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data
      return `rgb(${r},${g},${b})`
    }
    const grid = rgb(style.getPropertyValue("--chart-grid").trim())
    const border = rgb(style.getPropertyValue("--border").trim())
    const crosshair = rgb(style.getPropertyValue("--chart-crosshair").trim())
    const positiveLabel = rgb(style.getPropertyValue("--buy").trim())
    const chart = createChart(host.current, {
      autoSize: true,
      height: 400,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: rgb(style.getPropertyValue("--muted-foreground").trim()),
        attributionLogo: true,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: grid } },
      rightPriceScale: { borderColor: border },
      crosshair: {
        vertLine: { color: crosshair, labelBackgroundColor: positiveLabel },
        horzLine: { color: crosshair, labelBackgroundColor: positiveLabel },
      },
      localization: {
        locale: "en-IN",
        timeFormatter: (t: number) =>
          new Date(t * 1000).toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
          }),
      },
      timeScale: {
        borderColor: border,
        timeVisible: true,
        tickMarkFormatter: (t: number) =>
          new Date(t * 1000).toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          }),
      },
    })
    const positive = rgb(
      style.getPropertyValue("--positive").trim() || "#00a884"
    )
    const negative = rgb(
      style.getPropertyValue("--negative").trim() || "#e5484d"
    )
    const series = line
      ? chart.addSeries(LineSeries, { color: positive })
      : chart.addSeries(CandlestickSeries, {
          upColor: positive,
          downColor: negative,
          wickUpColor: positive,
          wickDownColor: negative,
          borderVisible: false,
        })
    let rows: (Omit<Candle, "time"> & { time: UTCTimestamp; value: number })[] =
      []
    const volume = !index
      ? chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "volume",
        })
      : null
    if (volume) {
      volume
        .priceScale()
        .applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
      series
        .priceScale()
        .applyOptions({ scaleMargins: { top: 0.08, bottom: 0.23 } })
    }
    chart.subscribeCrosshairMove((p) => {
      const c = rows.find((c) => c.time === p.time)
      setLegend(
        c
          ? `O ${money(c.open)}  H ${money(c.high)}  L ${money(c.low)}  C ${money(c.close)}${!index && c.volume != null ? `  Vol ${c.volume.toLocaleString("en-IN")}` : ""}`
          : ""
      )
    })
    let fitted = false
    let previous: Candle[] = []
    update.current = (next) => {
      const change = chartUpdate(previous, next)
      previous = next
      rows = next.map((c) => ({
        ...c,
        time: Math.floor(Date.parse(c.time) / 1000) as UTCTimestamp,
        value: c.close,
      }))
      if (change.replace) {
        series.setData(rows)
        volume?.setData(
          rows
            .filter((c) => c.volume != null)
            .map((c) => ({
              time: c.time,
              value: c.volume!,
              color: c.close >= c.open ? positive : negative,
            }))
        )
      } else {
        for (const candle of change.changed) {
          const row = {
            ...candle,
            time: Math.floor(Date.parse(candle.time) / 1000) as UTCTimestamp,
            value: candle.close,
          }
          series.update(row)
          volume?.update(
            row.volume == null
              ? { time: row.time }
              : {
                  time: row.time,
                  value: row.volume,
                  color: row.close >= row.open ? positive : negative,
                }
          )
        }
      }
      if (!fitted && rows.length) {
        chart.timeScale().fitContent()
        fitted = true
      }
    }
    return () => {
      update.current = null
      chart.remove()
    }
  }, [line, index, resolvedTheme])
  useEffect(() => {
    update.current?.(candles)
  }, [candles, line, index, resolvedTheme])
  return (
    <div className="flex flex-col gap-2">
      <p
        aria-live="polite"
        className="min-h-5 text-xs text-muted-foreground tabular-nums"
      >
        {legend ||
          (candles.length
            ? "Move the crosshair to inspect OHLC values · Times in IST"
            : "No candle data available for this trading session.")}
      </p>
      <div
        ref={host}
        role="img"
        aria-label={`${line ? "Line" : "Candlestick"} price chart, ${candles.length} candles. Zoom and drag to explore.`}
        className="h-[400px] w-full"
      />
      <p className="text-xs text-muted-foreground">
        Charts by{" "}
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
          TradingView Lightweight Charts™
        </a>
        {" · Copyright © 2025 TradingView, Inc."}
      </p>
    </div>
  )
}
