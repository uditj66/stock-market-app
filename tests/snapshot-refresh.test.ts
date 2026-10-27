import { expect, it, vi } from "vitest"
import { SnapshotRefresh } from "../services/live-feed/snapshot-refresh"
import { snapshotRankingsDelayed } from "../lib/stox/ranking-freshness"

const now = Date.parse("2026-10-27T06:30:00Z")
const yesterday = "2026-10-26T06:12:43Z"

it("recovers yesterday's snapshot while a browser is connected, then skips fresh data", async () => {
  let at = yesterday
  let time = now
  const refresh = vi.fn(async () => {
    at = new Date(time).toISOString()
  })
  const runner = new SnapshotRefresh({
    active: () => true,
    latest: async () => at,
    refresh,
    now: () => time,
  })
  await runner.tick()
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(runner.health.snapshotAt).toBe(new Date(now).toISOString())
  time += 60000
  await runner.tick()
  expect(refresh).toHaveBeenCalledTimes(1)
  time += 15 * 60000
  await runner.tick()
  expect(refresh).toHaveBeenCalledTimes(2)
})

it("does no work without subscribers and prevents overlapping refreshes", async () => {
  let active = false
  let finish!: () => void
  const refresh = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      })
  )
  const latest = vi.fn(async () => yesterday)
  const runner = new SnapshotRefresh({
    active: () => active,
    latest,
    refresh,
    now: () => now,
  })
  await runner.tick()
  expect(latest).not.toHaveBeenCalled()
  active = true
  const pending = runner.tick()
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  await runner.tick()
  expect(refresh).toHaveBeenCalledTimes(1)
  finish()
  await pending
  expect(runner.health.running).toBe(false)
})

it("contains failures, respects retry cooldown, and recovers on the next check", async () => {
  let time = now
  const latest = vi.fn(async (): Promise<string | null> => {
    throw new Error("private response")
  })
  const refresh = vi.fn(async () => {})
  const runner = new SnapshotRefresh({
    active: () => true,
    latest,
    refresh,
    now: () => time,
  })
  await runner.tick()
  expect(runner.health.error).toBe("SNAPSHOT_REFRESH_FAILED")
  await runner.tick()
  expect(latest).toHaveBeenCalledTimes(1)
  latest.mockResolvedValue(null)
  time += 60000
  await runner.tick()
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(runner.health.error).toBeNull()
})

it("warns about old or missing rankings during open sessions without treating closure as failure", () => {
  const open = {
    NSE: { status: "NORMAL_OPEN", asOf: new Date(now).toISOString() },
  }
  expect(snapshotRankingsDelayed(yesterday, open)).toBe(true)
  expect(snapshotRankingsDelayed(null, open)).toBe(true)
  expect(
    snapshotRankingsDelayed(new Date(now - 20 * 60000).toISOString(), open)
  ).toBe(false)
  expect(
    snapshotRankingsDelayed(yesterday, {
      NSE: { ...open.NSE, status: "NORMAL_CLOSE" },
    })
  ).toBe(false)
  expect(snapshotRankingsDelayed(yesterday, {})).toBe(false)
})
