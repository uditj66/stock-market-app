import type { Candle } from "./candles"
/** Full replacements are needed only when earlier bars changed or disappeared. */
export function chartUpdate(
  previous: Candle[],
  next: Candle[]
): { replace: boolean; changed: Candle[] } {
  const stable = Math.max(0, previous.length - 1)
  const same = (a: Candle, b: Candle | undefined) =>
    !!b &&
    a.time === b.time &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    a.inProgress === b.inProgress &&
    a.periodStart === b.periodStart &&
    a.volume === b.volume
  if (
    next.length < previous.length ||
    (previous.length > 0 &&
      next.length > 0 &&
      next.at(-1)!.time < previous.at(-1)!.time) ||
    previous.slice(0, stable).some((c, n) => !same(c, next[n]))
  )
    return { replace: true, changed: next }
  return {
    replace: !previous.length,
    changed: next
      .slice(stable)
      .filter((c, n) => !same(c, previous[stable + n])),
  }
}
