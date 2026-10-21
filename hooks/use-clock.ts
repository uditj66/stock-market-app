"use client"

import { useSyncExternalStore } from "react"

const listeners = new Set<() => void>()
let now = 0
let timer: ReturnType<typeof setInterval> | undefined
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!timer) {
    now = Date.now()
    timer = setInterval(() => {
      now = Date.now()
      listeners.forEach((notify) => notify())
    }, 15000)
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      clearInterval(timer)
      timer = undefined
    }
  }
}
const getSnapshot = () => now
const getServerSnapshot = () => 0

export function useClock() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
