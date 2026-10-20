import { MARKET } from "./market-config"
import { isUniverse } from "./universes"
export type FeedRequest = { keys: string[]; universe?: string; sort?: string }
export function validFeedRequest(request: FeedRequest) {
  return (
    request.keys.length <= MARKET.visibleLimit &&
    request.keys.every((key) =>
      /^(NSE|BSE)_(EQ|INDEX)\|[^|\r\n]{1,120}$/.test(key)
    ) &&
    (!request.universe || isUniverse(request.universe)) &&
    ["gainers", "losers", "volume"].includes(request.sort ?? "gainers")
  )
}
