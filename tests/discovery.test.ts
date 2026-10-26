import { describe, expect, it } from "vitest"
import { normalizeNews, normalizeMtf, articleUrl } from "../lib/stox/discovery"
import { validRecent } from "../lib/stox/recently-viewed"
import { taskQueue } from "../lib/stox/task-queue"
import { listing, bseListing, etf } from "./fixtures"

describe("discovery provider normalization", () => {
  it("deduplicates article associations, filters unsafe and old news, and sorts newest first", () => {
    const now = Date.now(),
      article = {
        heading: "Company update",
        summary: "A summary",
        article_link: "https://example.test/story",
        published_time: now - 1000,
      }
    const rows = normalizeNews(
      {
        data: [
          {
            [listing.key]: [
              article,
              { ...article, article_link: "javascript:alert(1)" },
              { ...article, heading: "" },
              {
                ...article,
                article_link: "https://example.test/old",
                published_time: now - 8 * 86400000,
              },
              {
                ...article,
                article_link: "https://example.test/new",
                published_time: now,
              },
            ],
          },
          { [bseListing.key]: [article] },
          { unknown: [article] },
        ],
      },
      [listing.key, bseListing.key],
      now
    )
    expect(rows).toHaveLength(2)
    expect(rows[0].url).toBe("https://example.test/new")
    expect(rows[1].instruments).toEqual([listing.key, bseListing.key])
    expect(articleUrl("https://user:password@example.test/")).toBeNull()
    expect(articleUrl("not a url")).toBeNull()
    expect(normalizeNews({ data: {} }, [])).toEqual([])
    expect(
      normalizeNews({ data: { [listing.key]: [article] } }, [listing.key], now)
    ).toHaveLength(1)
    expect(() => normalizeNews({ data: "invalid" }, [])).toThrow("Invalid news")
  })
  it("preserves missing MTF values, calculates change and resolves only active equities", () => {
    const row = (key: string, price: object) => ({ instrument_key: key, price })
    const rows = normalizeMtf(
      {
        data: {
          smartlist: [
            row(listing.key, {
              actual_price: 110,
              close_price: 100,
              margin_saved: 25,
            }),
            row(listing.key, {}),
            row(bseListing.key, { actual_price: null, close_price: 0 }),
            row(etf.key, {}),
            row("unknown", {}),
          ],
        },
      },
      [listing, bseListing, etf]
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      price: 110,
      changePct: 10,
      marginSaved: 25,
    })
    expect(rows[1]).toMatchObject({
      price: null,
      changePct: null,
      marginSaved: null,
    })
    expect(() => normalizeMtf({}, [])).toThrow("Invalid MTF")
  })
})
it("validates and bounds browser history without duplicate listings or indices", () => {
  expect(
    validRecent([
      listing,
      listing,
      etf,
      { ...listing, key: "NSE_INDEX|Nifty 50", kind: "index" },
      { ...listing, name: 3 },
      null,
    ])
  ).toEqual([listing, etf])
  expect(
    validRecent(
      Array.from({ length: 12 }, (_, n) => ({ ...listing, key: `NSE_EQ|${n}` }))
    )
  ).toHaveLength(8)
  expect(validRecent({})).toEqual([])
})
it("limits optional chart work to three concurrent jobs and releases failures", async () => {
  const run = taskQueue(3)
  let active = 0,
    maximum = 0
  const jobs = Array.from({ length: 9 }, (_, n) =>
    run(async () => {
      active++
      maximum = Math.max(maximum, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active--
      if (n === 2) throw new Error("unavailable")
      return n
    })
  )
  const results = await Promise.allSettled(jobs)
  expect(maximum).toBe(3)
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(8)
})
