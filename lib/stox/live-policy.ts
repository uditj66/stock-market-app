import type { Quote } from "./domain"
import type { FeedState } from "./live"
export function canStreamUniverse(
  total: number,
  loaded: number,
  expected: number,
  occupied: string[],
  visible: string[],
  members: string[],
  limit: number
) {
  return (
    total > 0 &&
    total === loaded &&
    (!expected || total === expected) &&
    new Set([...occupied, ...visible, ...members]).size <= limit
  )
}
export function feedState({
  connected,
  heartbeatAt,
  now,
  eligible,
  keys,
  segments,
  quotes,
  marketMessageAt,
}: {
  connected: boolean
  heartbeatAt: number
  now: number
  eligible: boolean
  keys: string[]
  segments: Record<string, string>
  quotes: Record<string, Quote>
  marketMessageAt?: number
}): FeedState {
  if (!connected || now - heartbeatAt > 45000) return "Reconnecting"
  if (!eligible) return "Snapshot"
  if (keys.some((k) => !segments[k.split("|")[0]])) return "Connecting"
  if (
    keys.length &&
    keys.every((k) => segments[k.split("|")[0]] !== "NORMAL_OPEN")
  )
    return "Market closed"
  if (marketMessageAt !== undefined && now - marketMessageAt > 45000)
    return "Reconnecting"
  if (!keys.length || keys.some((k) => !quotes[k]?.verifiedTime))
    return "Connecting"
  return "Live"
}
