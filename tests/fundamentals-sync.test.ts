import { afterEach, beforeEach, expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  runs: [] as Record<string, unknown>[],
  events: [] as string[],
  fetch: vi.fn(),
  summary: vi.fn(),
  queryError: false,
}))
vi.mock("../lib/stox/market-data", () => ({ tradingSessions: vi.fn() }))
vi.mock("node:fs/promises", () => ({ appendFile: state.summary }))
vi.mock("../lib/stox/data-provider", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../lib/stox/data-provider")>()
  return {
    ...actual,
    provider: state.fetch,
    database: () => ({
      rpc: async () => ({ data: true, error: null }),
      from: (table: string) => {
        let payload: Record<string, unknown> | undefined
        let columns = ""
        let key = ""
        let remove = false
        const builder = {
          insert: () => builder,
          select: (value: string) => {
            columns = value
            return builder
          },
          update: (value: Record<string, unknown>) => {
            payload = value
            return builder
          },
          delete: () => {
            remove = true
            return builder
          },
          eq: (name: string, value: string) => {
            if (name === "isin") key = value
            return builder
          },
          or: () => builder,
          order: () => builder,
          limit: () => {
            if (state.queryError && table === "company_fundamentals")
              return Promise.resolve({ data: null, error: { code: "TEST" } })
            const field = columns.includes("ratios_at")
              ? "ratios_at"
              : "profile_at"
            return Promise.resolve({
              data: state.rows.filter((row) => !row[field]),
              error: null,
            })
          },
          then: (resolve: (value: unknown) => unknown) => {
            if (table === "company_fundamentals" && payload) {
              Object.assign(
                state.rows.find((row) => row.isin === key)!,
                payload
              )
              state.events.push("company-saved")
            }
            if (table === "ingestion_runs" && payload) state.runs.push(payload)
            if (table === "ingestion_leases" && remove)
              state.events.push("lease-released")
            return Promise.resolve({ data: [], error: null }).then(resolve)
          },
        }
        return builder
      },
    }),
  }
})
import { main } from "../scripts/market-sync"
import { AppError } from "../lib/stox/data-provider"

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-10-21T00:00:00Z"))
  state.rows = [{ isin: "TEST" }]
  state.runs = []
  state.events = []
  state.queryError = false
  state.fetch.mockReset()
  state.summary.mockReset().mockResolvedValue(undefined)
  vi.stubEnv("GITHUB_ACTIONS", "true")
  vi.stubEnv("GITHUB_STEP_SUMMARY", "fixture-summary")
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
const throttled = () =>
  new AppError("RATE_LIMIT", "busy", 429, { source: "budget" })

it("settles a successful sibling before deferring and releasing the lease, then resumes remaining work", async () => {
  state.fetch
    .mockRejectedValueOnce(throttled())
    .mockImplementationOnce(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () => resolve({ data: { company_profile: "Profile" } }),
            2000
          )
        )
    )
  const run = main("fundamentals")
  await vi.advanceTimersByTimeAsync(1999)
  expect(state.events).not.toContain("lease-released")
  expect(state.runs).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(1)
  await run
  expect(state.runs.at(-1)).toMatchObject({
    status: "deferred",
    processed: 1,
    cursor: "TEST",
    error_code: "RATE_LIMIT_BUDGET",
  })
  expect(state.rows[0].profile_status).toBe("ready")
  expect(state.rows[0].ratios_at).toBeUndefined()
  expect(state.events).toEqual(["company-saved", "lease-released"])
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining("::warning")
  )
  expect(state.summary).toHaveBeenCalledWith(
    "fixture-summary",
    expect.stringContaining("Status: deferred")
  )
  state.fetch.mockResolvedValueOnce({ data: [] })
  await main("fundamentals")
  expect(state.fetch).toHaveBeenCalledTimes(3)
  expect(state.runs.at(-1)).toMatchObject({ status: "complete", processed: 1 })
})

it.each([
  "PROVIDER_AUTH",
  "TOKEN_MISSING",
  "NOT_CONFIGURED",
  "BUDGET_ERROR",
  "PROVIDER_ERROR",
])("does not hide %s behind a throttled sibling", async (code) => {
  state.fetch
    .mockRejectedValueOnce(throttled())
    .mockRejectedValueOnce(new AppError(code, "failure"))
  await expect(main("fundamentals")).rejects.toMatchObject({ code })
  expect(state.runs.at(-1)).toMatchObject({
    status: "failed",
    error_code: code,
  })
  expect(state.events.at(-1)).toBe("lease-released")
})

it("reports a genuine database queue failure and releases the lease", async () => {
  state.queryError = true
  await expect(main("fundamentals")).rejects.toThrow("DATABASE_TEST")
  expect(state.runs.at(-1)).toMatchObject({ status: "failed" })
  expect(state.events.at(-1)).toBe("lease-released")
})

it("defers when the job deadline prevents another pair", async () => {
  state.rows.push({ isin: "NEXT" })
  state.fetch.mockImplementation(async () => {
    vi.setSystemTime(Date.now() + 113000)
    return { data: [] }
  })
  await main("fundamentals")
  expect(state.fetch).toHaveBeenCalledTimes(2)
  expect(state.runs.at(-1)).toMatchObject({
    status: "deferred",
    processed: 2,
    error_code: "DEADLINE",
  })
  expect(state.rows[1].ratios_at).toBeUndefined()
})

it.each(["upstream", "deadline"] as const)(
  "records the %s deferral source",
  async (source) => {
    state.fetch.mockRejectedValue(
      new AppError("RATE_LIMIT", "busy", 429, { source })
    )
    await main("fundamentals")
    expect(state.runs.at(-1)).toMatchObject({
      status: "deferred",
      processed: 0,
      error_code: source === "deadline" ? "DEADLINE" : "RATE_LIMIT_UPSTREAM",
    })
  }
)

it("finishes an empty queue without a warning", async () => {
  state.rows = []
  await main("fundamentals")
  expect(state.runs.at(-1)).toMatchObject({ status: "complete", processed: 0 })
  expect(console.warn).not.toHaveBeenCalled()
})
