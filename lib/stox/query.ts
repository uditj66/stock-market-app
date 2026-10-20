import { z } from "zod"
import { universeIds } from "./universes"
export const pageSchema = z.coerce.number().int().min(1).max(100000)
export const filterSchema = z
  .object({
    universe: z.enum(universeIds).optional(),
    companies: z.enum(["true"]).optional(),
    q: z.string().trim().max(100).optional(),
    exchange: z.enum(["", "NSE", "BSE"]).optional(),
    kind: z.enum(["", "equity", "etf"]).optional(),
    sector: z.string().max(150).optional(),
    sort: z
      .enum(["name", "gainers", "losers", "volume", "price", "pe", "roe"])
      .optional(),
    priceMin: z.coerce.number().finite().min(0).optional(),
    priceMax: z.coerce.number().finite().min(0).optional(),
    changeMin: z.coerce.number().finite().optional(),
    changeMax: z.coerce.number().finite().optional(),
    volumeMin: z.coerce.number().finite().min(0).optional(),
    peMin: z.coerce.number().finite().optional(),
    peMax: z.coerce.number().finite().optional(),
    pbMin: z.coerce.number().finite().optional(),
    pbMax: z.coerce.number().finite().optional(),
    roeMin: z.coerce.number().finite().optional(),
    roceMin: z.coerce.number().finite().optional(),
  })
  .superRefine((v, ctx) => {
    for (const [a, b] of [
      [v.priceMin, v.priceMax],
      [v.changeMin, v.changeMax],
      [v.peMin, v.peMax],
      [v.pbMin, v.pbMax],
    ])
      if (a != null && b != null && a > b)
        ctx.addIssue({
          code: "custom",
          message: "Minimum must not exceed maximum.",
        })
  })
export function queryFilters(params: URLSearchParams) {
  return filterSchema.parse(
    Object.fromEntries([...params].filter(([, v]) => v !== ""))
  )
}
