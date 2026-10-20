import { describe, it, expect } from "vitest"
import protobuf from "protobufjs"
import { canStreamUniverse, feedState } from "../lib/stox/live-policy"
import { normalizeFeed } from "../lib/stox/feed-normalizer"
import type { Quote } from "../lib/stox/domain"
describe("live service coverage policy", () => {
  it("requires complete mapping and enough space for visible and account instruments", () => {
    expect(
      canStreamUniverse(
        50,
        50,
        50,
        [],
        ["extra"],
        Array.from({ length: 50 }, (_, i) => String(i)),
        50
      )
    ).toBe(false)
    expect(
      canStreamUniverse(
        50,
        50,
        50,
        [],
        [],
        Array.from({ length: 50 }, (_, i) => String(i)),
        50
      )
    ).toBe(true)
    expect(canStreamUniverse(49, 49, 50, [], [], [], 2000)).toBe(false)
    expect(canStreamUniverse(5177, 0, 5177, [], [], [], 2000)).toBe(false)
  })
  it("does not advertise live rankings after disconnect, restart or without all initial quotes", () => {
    const key = "NSE_EQ|A",
      base = {
        connected: true,
        heartbeatAt: 1000,
        now: 1000,
        eligible: true,
        keys: [key],
        segments: { NSE_EQ: "NORMAL_OPEN" },
        quotes: {} as Record<string, Quote>,
      }
    expect(feedState(base)).toBe("Connecting")
    const q = normalizeFeed(
      key,
      { ltpc: { ltp: 100, cp: 99, ltt: "1792470000000" } },
      "2026-10-20T10:00:00Z"
    )!
    expect(feedState({ ...base, quotes: { [key]: q } })).toBe("Live")
    expect(
      feedState({
        ...base,
        quotes: { [key]: q },
        now: 50000,
        heartbeatAt: 50000,
        marketMessageAt: 1000,
      })
    ).toBe("Reconnecting")
    expect(feedState({ ...base, quotes: { [key]: q }, connected: false })).toBe(
      "Reconnecting"
    )
    expect(feedState({ ...base, quotes: { [key]: q }, now: 47000 })).toBe(
      "Reconnecting"
    )
    expect(feedState({ ...base, eligible: false })).toBe("Snapshot")
    expect(feedState({ ...base, segments: { NSE_EQ: "NORMAL_CLOSE" } })).toBe(
      "Market closed"
    )
  })
  it("decodes the actual official protobuf schema before normalizing data", async () => {
    const root = await protobuf.load(
        "services/live-feed/MarketDataFeedV3.proto"
      ),
      type = root.lookupType(
        "com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse"
      )
    const message = type.fromObject({
      type: "live_feed",
      currentTs: "1792470000000",
      feeds: {
        "NSE_EQ|A": {
          fullFeed: {
            marketFF: {
              ltpc: { ltp: 105, cp: 100, ltt: "1792470000000" },
              vtt: "200",
            },
          },
        },
      },
    })
    const decoded = type.toObject(type.decode(type.encode(message).finish()), {
      longs: String,
      enums: String,
    })
    expect(
      normalizeFeed(
        "NSE_EQ|A",
        decoded.feeds["NSE_EQ|A"],
        "2026-10-20T10:00:00Z"
      )
    ).toMatchObject({ price: 105, changePct: 5, volume: 200 })
    expect(() => type.decode(new Uint8Array([255]))).toThrow()
  })
})
