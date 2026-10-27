"use client"
import { useCallback, useEffect, useState } from "react"
export function useRemote<T>(url: string | null, delay = 0, interval = 0) {
  const [resource, setResource] = useState<{
    url: string | null
    data: T | null
    error: string
    loading: boolean
  }>({ url: null, data: null, error: "", loading: false })
  const [retry, setRetry] = useState(0)
  const retryResource = useCallback(() => setRetry((value) => value + 1), [])
  useEffect(() => {
    if (!url) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>,
      running = false
    function schedule() {
      if (interval && !abort.signal.aborted)
        timer = setTimeout(() => {
          if (document.visibilityState === "visible") void load()
          else schedule()
        }, interval)
    }
    async function load() {
      if (running || abort.signal.aborted) return
      running = true
      try {
        const response = await fetch(url!, { signal: abort.signal }),
          data = await response.json()
        if (!response.ok)
          throw new Error(
            data.error?.message ?? "This data is currently unavailable."
          )
        if (!abort.signal.aborted)
          setResource({ url, data, error: "", loading: false })
      } catch (error) {
        if (!abort.signal.aborted)
          setResource((previous) => ({
            url,
            data: previous.url === url ? previous.data : null,
            error: error instanceof Error ? error.message : "Update failed.",
            loading: false,
          }))
      } finally {
        running = false
        schedule()
      }
    }
    const visible = () => {
      if (document.visibilityState === "visible" && !running) {
        clearTimeout(timer)
        void load()
      }
    }
    timer = setTimeout(() => void load(), delay)
    document.addEventListener("visibilitychange", visible)
    return () => {
      abort.abort()
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", visible)
    }
  }, [url, delay, interval, retry])
  return {
    data: resource.url === url ? resource.data : null,
    loading: !!url && (resource.url !== url || resource.loading),
    error: resource.url === url ? resource.error : "",
    retry: retryResource,
  }
}
