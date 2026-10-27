"use client"
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"
import { useRemote } from "./use-remote"
import type { RankingStatus } from "@/lib/stox/catalogue"
import {
  rankingResources,
  type RankingSnapshot,
} from "@/lib/stox/ranking-resource"

/** A single response advances all discovery sections to one generation. */
export function useRankingDiscovery(universe: string, sort: string) {
  const status = useRemote<RankingStatus>(
    "/api/market?type=ranking-status",
    0,
    10000
  )
  const subscribe = useCallback(
    (listener: () => void) =>
      rankingResources.subscribe(universe, sort, listener),
    [universe, sort]
  )
  const get = useCallback(
    () => rankingResources.get(universe, sort),
    [universe, sort]
  )
  const empty = useMemo<RankingSnapshot>(
    () => ({ data: null, error: "", refreshing: false }),
    []
  )
  const getServer = useCallback(() => empty, [empty])
  const resource = useSyncExternalStore(subscribe, get, getServer)
  const generation = status.data?.generationId ?? undefined
  useEffect(() => {
    void rankingResources.hydrate(universe, sort)
    void rankingResources.load(universe, sort, generation)
  }, [universe, sort, generation])
  return {
    data: resource.data,
    loading: !resource.data && !resource.status && !resource.error,
    error: resource.error || (resource.data ? "" : status.error),
    status: status.data ?? resource.status ?? resource.data?.status,
    retry: () => {
      status.retry()
      void rankingResources.load(universe, sort, undefined, true)
    },
  }
}
