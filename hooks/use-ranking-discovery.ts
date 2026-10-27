"use client"
import { useEffect, useState } from "react"
import { useRemote } from "./use-remote"
import type { RankingBundle, RankingStatus } from "@/lib/stox/catalogue"

/** A single response advances all discovery sections to one generation. */
export function useRankingDiscovery(universe: string, sort: string) {
  const status = useRemote<RankingStatus>(
    "/api/market?type=ranking-status",
    0,
    10000
  )
  const generation = status.data?.generationId
  const scope = `${universe}:${sort}`
  const [retry, setRetry] = useState(0)
  const [resource, setResource] = useState<{
    scope: string
    data: RankingBundle | null
    error: string
  }>({ scope: "", data: null, error: "" })
  const retryStatus = status.retry
  useEffect(() => {
    if (!generation) return
    const abort = new AbortController()
    void fetch(
      `/api/market?type=rankings&generationId=${generation}&universe=${universe}&sort=${sort}`,
      { signal: abort.signal, cache: "no-store" }
    )
      .then(async (response) => {
        const body = await response.json()
        if (response.status === 410) {
          retryStatus()
          return
        }
        if (!response.ok)
          throw new Error(
            body.error?.message ?? "Rankings could not be refreshed."
          )
        if (!abort.signal.aborted) setResource({ scope, data: body, error: "" })
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setResource((previous) => ({
            scope,
            data: previous.scope === scope ? previous.data : null,
            error:
              error instanceof Error
                ? error.message
                : "Rankings could not be refreshed.",
          }))
      })
    return () => abort.abort()
  }, [generation, universe, sort, scope, retry, retryStatus])
  const data = resource.scope === scope ? resource.data : null
  return {
    data,
    loading:
      status.loading ||
      (!!generation && !data && !resource.error && !status.error),
    error: (resource.scope === scope ? resource.error : "") || status.error,
    status: status.data,
    retry: () => {
      status.retry()
      setRetry((value) => value + 1)
    },
  }
}
