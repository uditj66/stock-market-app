import type { MetadataRoute } from "next"

const BASE_URL = "https://stock-market-app-lyart-chi.vercel.app"

/**
 * Static routes for the sitemap.
 * As you add pages (e.g. /markets, /stocks/[ticker]), add them here
 * or fetch them dynamically from your data source.
 */
const staticRoutes: MetadataRoute.Sitemap = [
  {
    url: BASE_URL,
    lastModified: new Date(),
    changeFrequency: "daily",
    priority: 1,
  },
  {
    url: `${BASE_URL}/markets`,
    lastModified: new Date(),
    changeFrequency: "hourly",
    priority: 0.9,
  },
  {
    url: `${BASE_URL}/portfolio`,
    lastModified: new Date(),
    changeFrequency: "daily",
    priority: 0.7,
  },
  {
    url: `${BASE_URL}/watchlist`,
    lastModified: new Date(),
    changeFrequency: "daily",
    priority: 0.7,
  },
]

/**
 * TODO: Replace this with a real data fetch once you have stock pages.
 *
 * Example:
 *   const tickers = await fetchAllTickers()
 *   const stockPages = tickers.map((ticker) => ({
 *     url: `${BASE_URL}/stocks/${ticker}`,
 *     lastModified: new Date(),
 *     changeFrequency: 'hourly' as const,
 *     priority: 0.8,
 *   }))
 */
const stockPages: MetadataRoute.Sitemap = []

export default function sitemap(): MetadataRoute.Sitemap {
  return [...staticRoutes, ...stockPages]
}
