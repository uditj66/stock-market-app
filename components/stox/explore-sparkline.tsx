"use client"
import { useEffect, useRef, useState } from "react"
import { chartResources, type ChartPayload } from "@/lib/stox/chart-resource"
import { taskQueue } from "@/lib/stox/task-queue"
import { changeDirection } from "@/lib/stox/format"
import { stamp } from "./ui-patterns"

const run = taskQueue(3)
export function ExploreSparkline({ instrument }: { instrument: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [loaded, setLoaded] = useState<{ key: string; data?: ChartPayload }>()
  useEffect(() => {
    let active = true
    const request = { instrument, range: "1D" as const, interval: "5" }
    const load = () =>
      void run(async () => {
        if (!active) return
        await chartResources.load(request)
        if (active)
          setLoaded({ key: instrument, data: chartResources.get(request).data })
      })
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect()
        load()
      }
    })
    if (ref.current) observer.observe(ref.current)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [instrument])
  const payload = loaded?.key === instrument ? loaded.data : undefined
  const points = payload?.data ?? []
  const low = Math.min(...points.map((p) => p.close)),
    high = Math.max(...points.map((p) => p.close))
  const path = points
    .map(
      (p, n) =>
        `${n ? "L" : "M"}${((n / (points.length - 1)) * 96 + 2).toFixed(2)},${(26 - ((p.close - low) / (high - low || 1)) * 24).toFixed(2)}`
    )
    .join(" ")
  return (
    <span ref={ref} className="explore-sparkline">
      {points.length >= 2 ? (
        <svg
          viewBox="0 0 100 30"
          role="img"
          aria-label={`Intraday trend, ${payload?.cacheState === "stale" ? "cached, " : ""}as of ${stamp(payload?.lastCandleAt ?? points.at(-1)?.time)}`}
          className={changeDirection(points.at(-1)!.close - points[0].close)}
        >
          <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" />
          <title>
            {payload?.sessionDate ?? ""} ·{" "}
            {stamp(payload?.lastCandleAt ?? points.at(-1)?.time)}
          </title>
        </svg>
      ) : (
        <span className="text-xs text-muted-foreground">
          {loaded?.key === instrument ? "Unavailable" : "Loading chart…"}
        </span>
      )}
    </span>
  )
}
