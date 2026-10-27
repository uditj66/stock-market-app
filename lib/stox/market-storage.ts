/** Public market data only. Accounts, tokens and orders never enter this store. */
export const MARKET_CACHE_MAX_AGE = 7 * 86400000
export type CacheMetadata = {
  key: string
  kind: "history" | "instrument" | "quote" | "rankings"
  savedAt: number
  accessedAt: number
  bytes: number
}
type RecordRow = CacheMetadata & { data: unknown }
const validAge = (at: number, now = Date.now()) =>
  Number.isFinite(at) && at <= now + 10000 && now - at <= MARKET_CACHE_MAX_AGE
export function retainedMarketKeys(rows: CacheMetadata[], now = Date.now()) {
  const keep = new Set<string>()
  let histories = 0,
    bytes = 0,
    instruments = 0,
    quotes = 0,
    rankings = 0
  for (const item of [...rows]
    .filter(
      (r) =>
        r &&
        typeof r.key === "string" &&
        validAge(r.savedAt, now) &&
        Number.isFinite(r.bytes) &&
        r.bytes >= 0
    )
    .sort((a, b) => b.accessedAt - a.accessedAt)) {
    if (item.kind === "history") {
      if (histories >= 24 || bytes + item.bytes > 10 * 1024 * 1024) continue
      histories++
      bytes += item.bytes
    } else if (item.kind === "rankings") {
      if (rankings++ >= 24) continue
    } else if (item.kind === "instrument") {
      if (instruments++ >= 50) continue
    } else if (item.kind === "quote") {
      if (quotes++ >= 50) continue
    } else continue
    keep.add(item.key)
  }
  return keep
}
let database: Promise<IDBDatabase | undefined> | undefined
function open() {
  if (typeof indexedDB === "undefined") return Promise.resolve(undefined)
  return (database ??= new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), 500),
      request = indexedDB.open("stox-public-market-v1", 2)
    request.onupgradeneeded = () => {
      const db = request.result
      const entries = db.objectStoreNames.contains("entries")
        ? request.transaction!.objectStore("entries")
        : db.createObjectStore("entries", { keyPath: "key" })
      if (!entries.indexNames.contains("kind"))
        entries.createIndex("kind", "kind")
      if (!db.objectStoreNames.contains("metadata")) {
        const metadata = db.createObjectStore("metadata", { keyPath: "key" })
        entries.openCursor().onsuccess = (event) => {
          const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result
          if (cursor) {
            const { key, kind, savedAt, accessedAt, bytes } =
              cursor.value as RecordRow
            metadata.put({ key, kind, savedAt, accessedAt, bytes })
            cursor.continue()
          }
        }
      }
    }
    request.onsuccess = () => {
      clearTimeout(timer)
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = request.onblocked = () => {
      clearTimeout(timer)
      resolve(undefined)
    }
  }))
}
function readRequest<T>(request: IDBRequest<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), 500)
    request.onsuccess = () => {
      clearTimeout(timer)
      resolve(request.result)
    }
    request.onerror = () => {
      clearTimeout(timer)
      resolve(fallback)
    }
  })
}
export async function readMarketCache(key: string): Promise<unknown> {
  try {
    const db = await open()
    if (!db) return undefined
    const row = await readRequest<RecordRow | undefined>(
      db.transaction("entries").objectStore("entries").get(key),
      undefined
    )
    if (!row || !validAge(row.savedAt)) return undefined
    // Touch metadata only, avoiding large candle-array copies on every read.
    const metadata = db
      .transaction("metadata", "readwrite")
      .objectStore("metadata")
    const { kind, savedAt, bytes } = row
    metadata.put({ key, kind, savedAt, bytes, accessedAt: Date.now() })
    return row.data
  } catch {
    return undefined
  }
}
let queue = Promise.resolve()
export function writeMarketCache(
  key: string,
  kind: CacheMetadata["kind"],
  data: unknown,
  savedAt = Date.now()
) {
  queue = queue
    .then(async () => {
      const db = await open()
      if (!db) return
      const bytes = new Blob([JSON.stringify(data)]).size
      if (bytes > 10 * 1024 * 1024) return
      const row: RecordRow = {
        key,
        kind,
        data,
        savedAt,
        accessedAt: Date.now(),
        bytes,
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1000)
        const tx = db.transaction(["entries", "metadata"], "readwrite"),
          entries = tx.objectStore("entries"),
          metadata = tx.objectStore("metadata")
        const request = metadata.getAll()
        request.onsuccess = () => {
          const all = (request.result as CacheMetadata[]).filter(
            (r) => r.key !== key
          )
          const meta: CacheMetadata = {
            key,
            kind,
            savedAt,
            bytes,
            accessedAt: row.accessedAt,
          }
          all.push(meta)
          const keep = retainedMarketKeys(all)
          if (keep.has(key)) {
            entries.put(row)
            metadata.put(meta)
          }
          for (const item of all)
            if (!keep.has(item.key)) {
              entries.delete(item.key)
              metadata.delete(item.key)
            }
        }
        tx.oncomplete =
          tx.onerror =
          tx.onabort =
            () => {
              clearTimeout(timer)
              resolve()
            }
      })
    })
    .catch(() => {})
  return queue
}
export async function readMarketKind(kind: CacheMetadata["kind"]) {
  try {
    const db = await open()
    if (!db) return []
    const rows = await readRequest<RecordRow[]>(
      db
        .transaction("entries")
        .objectStore("entries")
        .index("kind")
        .getAll(kind),
      []
    )
    return rows.filter((r) => r && validAge(r.savedAt)).map((r) => r.data)
  } catch {
    return []
  }
}
