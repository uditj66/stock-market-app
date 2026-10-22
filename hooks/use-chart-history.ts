"use client"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import {
  chartResources,
  type ChartRequest,
  type ChartSnapshot,
} from "@/lib/stox/chart-resource"
import { CHART_INTERVALS } from "@/lib/stox/chart-history"
import { MARKET_CACHE_MAX_AGE } from "@/lib/stox/market-storage"
import { useClock } from "./use-clock"
export function useChartHistory(request: ChartRequest, epoch: number) {
  const now = useClock()
  const { instrument, range, interval } = request
  const stable = useMemo(
    () => ({ instrument, range, interval }),
    [instrument, range, interval]
  )
  const [previous, setPrevious] = useState<ChartSnapshot>()
  const subscribe = useCallback(
    (listener: () => void) =>
      chartResources.subscribe(stable, () => {
        const next = chartResources.get(stable)
        if (next.data) setPrevious(next)
        listener()
      }),
    [stable]
  )
  const get = useCallback(() => chartResources.get(stable), [stable])
  const snapshot = useSyncExternalStore(subscribe, get, get)
  const previousAt =
    Date.parse(previous?.data?.cacheUpdatedAt ?? "") ||
    previous?.receivedAt ||
    0
  const displayed = snapshot.data
    ? snapshot
    : previous?.request.instrument === instrument &&
        now - previousAt <= MARKET_CACHE_MAX_AGE
      ? previous
      : undefined
  const epochRef = useRef(epoch)
  useEffect(() => {
    let active = true
    const force = epochRef.current !== epoch
    epochRef.current = epoch
    void chartResources.load(stable, force).then(() => {
      const next = chartResources.get(stable)
      if (active && next.data) setPrevious(next)
    })
    const poll = () => {
      if (document.visibilityState === "visible")
        void chartResources.load(stable)
    }
    document.addEventListener("visibilitychange", poll)
    const timer = CHART_INTERVALS[stable.range].timed
      ? setInterval(poll, 60000)
      : undefined
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener("visibilitychange", poll)
    }
  }, [stable, epoch])
  return {
    displayed,
    requested: snapshot,
    retry: () => {
      void chartResources.load(stable, true)
    },
  }
}
