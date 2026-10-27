"use client"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react"
import { chartResources, type ChartSnapshot } from "@/lib/stox/chart-resource"
import { Skeleton } from "@/components/ui/skeleton"
import { taskQueue } from "@/lib/stox/task-queue"
import type { changeDirection } from "@/lib/stox/format"
import { stamp } from "./ui-patterns"

const run = taskQueue(3)
export function ExploreSparkline({
  instrument,
  direction,
}: {
  instrument: string
  direction: ReturnType<typeof changeDirection>
}) {
  const ref = useRef<HTMLDivElement>(null)
  const request = useMemo(
    () => ({ instrument, range: "1D" as const, interval: "5" }),
    [instrument]
  )
  const subscribe = useCallback(
    (listener: () => void) => chartResources.subscribe(request, listener),
    [request]
  )
  const get = useCallback(() => chartResources.get(request), [request])
  const empty = useMemo<ChartSnapshot>(
    () => ({
      request,
      cached: false,
      refreshing: false,
      error: "",
      receivedAt: 0,
    }),
    [request]
  )
  const getServer = useCallback(() => empty, [empty])
  const snapshot = useSyncExternalStore(subscribe, get, getServer)
  useEffect(() => {
    const controller = new AbortController()
    void chartResources.hydrate(request)
    const load = () =>
      void chartResources.load(request, false, false, {
        schedule: run,
        signal: controller.signal,
      })
    if (typeof IntersectionObserver === "undefined") {
      load()
      return () => controller.abort()
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          load()
        }
      },
      { rootMargin: "600px" }
    )
    if (ref.current) observer.observe(ref.current)
    return () => {
      controller.abort()
      observer.disconnect()
    }
  }, [request])
  const payload = snapshot.data
  const points = payload?.data ?? []
  const low = Math.min(...points.map((p) => p.close)),
    high = Math.max(...points.map((p) => p.close))
  const path =
    points.length >= 2
      ? points
          .map(
            (p, n) =>
              `${n ? "L" : "M"}${((n / (points.length - 1)) * 96 + 2).toFixed(2)},${(26 - ((p.close - low) / (high - low || 1)) * 24).toFixed(2)}`
          )
          .join(" ")
      : ""
  const asOf = stamp(payload?.lastCandleAt ?? points.at(-1)?.time)
  const cached = snapshot.cached || payload?.cacheState === "stale"
  return (
    <div ref={ref} className="explore-sparkline">
      {points.length >= 2 ? (
        <>
          <svg
            viewBox="0 0 100 30"
            role="img"
            aria-label={`Intraday trend, ${direction} daily change, ${cached ? "cached, " : ""}as of ${asOf}`}
            className={direction}
          >
            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <title>
              {payload?.sessionDate ?? ""} ·{" "}
              {stamp(payload?.lastCandleAt ?? points.at(-1)?.time)}
            </title>
          </svg>
          {cached && (
            <span
              className="block truncate text-xs text-muted-foreground"
              title={`Cached · ${asOf}`}
            >
              Cached · {asOf}
            </span>
          )}
        </>
      ) : payload || snapshot.error ? (
        <span className="text-xs text-muted-foreground">Unavailable</span>
      ) : (
        <Skeleton
          role="status"
          aria-label="Loading chart"
          className="h-[30px] w-[100px]"
        />
      )}
    </div>
  )
}
