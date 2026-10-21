import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ rpc: mocks.rpc }),
}))
import { provider } from "../lib/stox/data-provider"

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-10-21T00:00:00Z"))
  vi.stubEnv("UPSTOX_ACCESS_TOKEN", "test-token")
  vi.stubEnv("UPSTOX_TOKEN_EXPIRY", "")
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.supabase.co")
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key")
  mocks.rpc.mockReset().mockImplementation(() => ({
    abortSignal: () => Promise.resolve({ data: true, error: null }),
  }))
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"data":{}}')))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const path = "/v2/fundamentals/TEST/key-ratios"
const limited = (retry: string) =>
  new Response("", { status: 429, headers: { "Retry-After": retry } })

describe("provider deadlines and rate limits", () => {
  it("waits within the budget deadline without making an upstream request", async () => {
    mocks.rpc.mockImplementation(() => ({
      abortSignal: () => Promise.resolve({ data: false, error: null }),
    }))
    const result = provider(path, {
      wait: true,
      deadline: Date.now() + 4500,
    }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(4000)
    expect(await result).toMatchObject({
      code: "RATE_LIMIT",
      rateLimit: { source: "budget" },
    })
    expect(fetch).not.toHaveBeenCalled()
  })
  it("does not reserve or fetch after the deadline", async () => {
    await expect(
      provider(path, { deadline: Date.now() })
    ).rejects.toMatchObject({ rateLimit: { source: "deadline" } })
    expect(fetch).not.toHaveBeenCalled()
  })
  it.each(["40", "Wed, 21 Oct 2026 00:00:40 GMT"])(
    "honours Retry-After %s without the old 30-second cap",
    async (retry) => {
      vi.mocked(fetch)
        .mockResolvedValueOnce(limited(retry))
        .mockResolvedValueOnce(new Response('{"data":{"ok":true}}'))
      const result = provider(path, {
        wait: true,
        deadline: Date.now() + 60000,
      })
      await vi.advanceTimersByTimeAsync(39999)
      expect(fetch).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(await result).toEqual({ data: { ok: true } })
      expect(mocks.rpc).toHaveBeenCalledTimes(2)
    }
  )
  it("defers rather than shortening a cooldown that cannot fit", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(limited("120"))
    await expect(
      provider(path, { wait: true, deadline: Date.now() + 50000 })
    ).rejects.toMatchObject({
      code: "RATE_LIMIT",
      rateLimit: { source: "upstream", retryAfterMs: 120000 },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it("bounds repeated upstream throttling", async () => {
    vi.mocked(fetch).mockImplementation(async () => limited("1"))
    const result = provider(path, { wait: true }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await result).toMatchObject({ rateLimit: { source: "upstream" } })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it("bounds fetch timeout by the remaining deadline", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    vi.mocked(fetch).mockImplementation(
      () =>
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("timeout")), 250)
        )
    )
    const result = provider(path, { deadline: Date.now() + 250 }).catch(
      (e) => e
    )
    await vi.advanceTimersByTimeAsync(250)
    expect(await result).toMatchObject({ rateLimit: { source: "deadline" } })
    expect(timeout.mock.calls.every(([ms]) => ms <= 250)).toBe(true)
  })
  it("preserves database errors when reacquiring budget after a 429", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(limited("1"))
    mocks.rpc
      .mockImplementationOnce(() => ({
        abortSignal: () => Promise.resolve({ data: true, error: null }),
      }))
      .mockImplementationOnce(() => ({
        abortSignal: () =>
          Promise.resolve({
            data: null,
            error: { message: "database failure" },
          }),
      }))
    const result = provider(path, { wait: true }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await result).toMatchObject({ code: "BUDGET_ERROR" })
  })
  it.each([
    [401, "PROVIDER_AUTH"],
    [500, "PROVIDER_ERROR"],
  ])("keeps HTTP %s as a genuine failure", async (status, code) => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response("", { status: Number(status) })
    )
    await expect(provider(path, { wait: true })).rejects.toMatchObject({ code })
  })
})
