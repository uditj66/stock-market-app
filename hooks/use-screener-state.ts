"use client"
import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  readScreenDraft,
  screenErrors,
  screenParams,
  screenPresets,
  type ScreenPreset,
  type ScreenDraft,
} from "@/lib/stox/screener"

export function useScreenerState() {
  const token = useSearchParams().toString()
  const [draft, setDraft] = useState(() =>
    readScreenDraft(new URLSearchParams(token))
  )
  const current = useRef(draft)
  const committed = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function cancel() {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => {
    // Native history can publish consecutive updates before React commits them.
    // An older search-param render must never replace a newer local edit.
    if (token !== new URLSearchParams(window.location.search).toString()) return
    if (token === committed.current) return
    if (timer.current) clearTimeout(timer.current)
    const next = readScreenDraft(new URLSearchParams(token))
    current.current = next
    setDraft(next)
  }, [token])
  useEffect(() => {
    function restore() {
      if (timer.current) clearTimeout(timer.current)
      committed.current = null
      const next = readScreenDraft(new URLSearchParams(window.location.search))
      current.current = next
      setDraft(next)
    }
    window.addEventListener("popstate", restore)
    return () => {
      window.removeEventListener("popstate", restore)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])
  function commit(next: ScreenDraft) {
    if (Object.keys(screenErrors(next)).length) return
    const value = screenParams(next)
    if (value === new URLSearchParams(window.location.search).toString()) return
    committed.current = value
    window.history.pushState(null, "", `/screener?${value}`)
  }
  function replace(next: ScreenDraft, delayed = false) {
    cancel()
    current.current = next
    setDraft(next)
    if (delayed) timer.current = setTimeout(() => commit(current.current), 300)
    else commit(next)
  }
  function change(key: string, value: string, delayed = false) {
    const next: ScreenDraft = {
      ...current.current,
      [key]: value,
      ...(key === "page" ? {} : { page: "1" }),
    }
    const preset = screenPresets[current.current.preset as ScreenPreset]
    if (preset && key in preset.values) delete next.preset
    replace(next, delayed)
  }
  const applied = readScreenDraft(new URLSearchParams(token))
  return {
    draft,
    applied,
    errors: screenErrors(draft),
    change,
    replace,
    requestToken: screenParams(applied),
  }
}
