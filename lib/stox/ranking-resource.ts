import { z } from "zod"
import type { RankingBundle, RankingStatus } from "./catalogue"
import {
  MARKET_CACHE_MAX_AGE,
  readMarketCache,
  writeMarketCache,
} from "./market-storage"

const timestamp = z.iso.datetime({ offset: true }).nullable()
const statusSchema = z
  .object({
    generationId: z.uuid().nullable(),
    publishedAt: timestamp,
    startedAt: timestamp,
    collectedAt: timestamp,
    session: z.enum(["open", "closed", "unknown"]),
    enabled: z.boolean(),
    serving: z.boolean(),
    delayed: z.boolean(),
  })
  .passthrough()
const pageSchema = z
  .object({
    data: z.array(
      z
        .object({
          key: z.string(),
          name: z.string(),
          symbol: z.string(),
          exchange: z.enum(["NSE", "BSE"]),
          kind: z.enum(["equity", "etf", "index", "reit"]),
          price: z.number().nullable(),
          changePct: z.number().nullable(),
          volume: z.number().nullable(),
        })
        .passthrough()
    ),
    coverage: z
      .object({ snapshotId: z.uuid().nullable(), snapshotAt: timestamp })
      .passthrough(),
    ranking: z
      .object({
        coverage: z
          .object({
            officialCount: z.number().nullable(),
            resolvedCount: z.number(),
            pricedCount: z.number(),
            missingISINs: z.array(z.string()),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough()
export function validRankingBundle(value: unknown): value is RankingBundle {
  const parsed = z
    .object({
      status: statusSchema,
      active: pageSchema,
      movers: pageSchema,
      etfs: pageSchema,
    })
    .safeParse(value)
  return (
    parsed.success &&
    !!parsed.data.status.generationId &&
    [parsed.data.active, parsed.data.movers, parsed.data.etfs].every(
      (page) => page.coverage.snapshotId === parsed.data.status.generationId
    )
  )
}
export const rankingKey = (universe: string, sort: string) =>
  `rankings:v1:${universe}:${sort}`
export type RankingSnapshot = {
  data: RankingBundle | null
  status?: RankingStatus
  error: string
  refreshing: boolean
}
type Entry = {
  snapshot: RankingSnapshot
  listeners: Set<() => void>
  hydration?: Promise<void>
  inflight?: Promise<void>
  verified: boolean
  receivedAt: number
}
type Options = {
  fetcher?: typeof fetch
  read?: typeof readMarketCache
  write?: typeof writeMarketCache
}

/** Public bundles are published atomically; each selection owns its own entry. */
export class RankingResources {
  private entries = new Map<string, Entry>()
  constructor(private options: Options = {}) {}
  private entry(universe: string, sort: string) {
    const key = rankingKey(universe, sort)
    let entry = this.entries.get(key)
    if (!entry) {
      entry = {
        snapshot: { data: null, error: "", refreshing: false },
        listeners: new Set(),
        verified: false,
        receivedAt: 0,
      }
      this.entries.set(key, entry)
      for (const [oldKey, old] of this.entries) {
        if (this.entries.size <= 24) break
        if (oldKey !== key && !old.listeners.size && !old.inflight)
          this.entries.delete(oldKey)
      }
    }
    return entry
  }
  get = (universe: string, sort: string) => {
    const entry = this.entry(universe, sort)
    if (
      entry.snapshot.data &&
      Date.now() - entry.receivedAt > MARKET_CACHE_MAX_AGE
    ) {
      entry.snapshot = { ...entry.snapshot, data: null }
      entry.verified = false
    }
    return entry.snapshot
  }
  subscribe = (universe: string, sort: string, listener: () => void) => {
    const entry = this.entry(universe, sort)
    entry.listeners.add(listener)
    return () => {
      entry.listeners.delete(listener)
    }
  }
  private publish(entry: Entry, update: Partial<RankingSnapshot>) {
    entry.snapshot = { ...entry.snapshot, ...update }
    entry.listeners.forEach((listener) => listener())
  }
  hydrate(universe: string, sort: string) {
    const entry = this.entry(universe, sort)
    return (entry.hydration ??= (async () => {
      try {
        const row = (await (this.options.read ?? readMarketCache)(
          rankingKey(universe, sort)
        )) as { bundle?: unknown; receivedAt?: number } | undefined
        if (
          !entry.verified &&
          !entry.snapshot.data &&
          row &&
          typeof row.receivedAt === "number" &&
          row.receivedAt <= Date.now() + 10000 &&
          Date.now() - row.receivedAt <= MARKET_CACHE_MAX_AGE &&
          validRankingBundle(row.bundle)
        ) {
          entry.receivedAt = row.receivedAt
          this.publish(entry, { data: row.bundle })
        }
      } catch {
        /* Storage is optional. */
      }
    })())
  }
  async load(
    universe: string,
    sort: string,
    generation?: string,
    force = false
  ): Promise<void> {
    const entry = this.entry(universe, sort)
    if (entry.inflight) {
      await entry.inflight
      if (generation && entry.snapshot.data?.status.generationId !== generation)
        return this.load(universe, sort, generation)
      return
    }
    if (
      !force &&
      entry.verified &&
      generation &&
      entry.snapshot.data?.status.generationId === generation
    )
      return
    void this.hydrate(universe, sort)
    this.publish(entry, { refreshing: true, error: "" })
    entry.inflight = (async () => {
      try {
        let selected = generation
        for (let attempt = 0; attempt < 2; attempt++) {
          const params = new URLSearchParams({
            type: "rankings",
            universe,
            sort,
          })
          if (selected) params.set("generationId", selected)
          const response = await (this.options.fetcher ?? fetch)(
            `/api/market?${params}`,
            { cache: "no-store", signal: AbortSignal.timeout(20000) }
          )
          const body = await response.json()
          if (response.status === 410 && selected && attempt === 0) {
            selected = undefined
            continue
          }
          if (!response.ok)
            throw new Error(
              body.error?.message ?? "Rankings could not be refreshed."
            )
          const current = entry.snapshot.data
          if (
            current?.status.publishedAt &&
            body.status?.publishedAt &&
            Date.parse(body.status.publishedAt) <
              Date.parse(current.status.publishedAt)
          )
            return
          if (
            body.active === null &&
            body.movers === null &&
            body.etfs === null &&
            statusSchema.safeParse(body.status).success &&
            body.status.generationId === null
          ) {
            entry.verified = true
            this.publish(entry, { data: null, status: body.status })
            void (this.options.write ?? writeMarketCache)(
              rankingKey(universe, sort),
              "rankings",
              { bundle: null, receivedAt: Date.now() }
            )
            return
          }
          if (
            !validRankingBundle(body) ||
            (selected && body.status.generationId !== selected)
          )
            throw new Error("The rankings response was invalid.")
          entry.verified = true
          entry.receivedAt = Date.now()
          this.publish(entry, { data: body, status: body.status })
          void (this.options.write ?? writeMarketCache)(
            rankingKey(universe, sort),
            "rankings",
            { bundle: body, receivedAt: entry.receivedAt }
          )
          return
        }
      } catch (error) {
        this.publish(entry, {
          error:
            error instanceof Error
              ? error.message
              : "Rankings could not be refreshed.",
        })
      }
    })().finally(() => {
      entry.inflight = undefined
      this.publish(entry, { refreshing: false })
    })
    return entry.inflight
  }
}
export const rankingResources = new RankingResources()
