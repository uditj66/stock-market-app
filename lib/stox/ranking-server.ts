import "server-only"
import { database, AppError } from "./data-provider"
import { screenMarket } from "./market-data"
import type { RankingBundle, RankingStatus } from "./catalogue"

export async function rankingStatus(
  generationId?: string
): Promise<RankingStatus> {
  const { data, error } = await database().rpc("ranking_status", {
    p_snapshot: generationId ?? null,
  })
  if (error)
    throw new AppError(
      "RANKING_STATUS_ERROR",
      "Ranking refresh status is unavailable.",
      503
    )
  return data
}
export async function rankingBundle(
  generationId: string,
  universe: string,
  sort: string
): Promise<RankingBundle> {
  const [active, movers, etfs, status] = await Promise.all([
    screenMarket(
      { companies: "true", universe: "all", sort: "volume", volumeMin: 0 },
      1,
      4,
      generationId
    ),
    screenMarket(
      {
        companies: "true",
        universe,
        sort,
        ...(sort === "gainers"
          ? { changeMin: 0.01 }
          : sort === "losers"
            ? { changeMax: -0.01 }
            : { volumeMin: 0 }),
      },
      1,
      6,
      generationId
    ),
    screenMarket(
      { kind: "etf", sort: "volume", volumeMin: 0 },
      1,
      4,
      generationId
    ),
    rankingStatus(generationId),
  ])
  return { active, movers, etfs, status }
}
