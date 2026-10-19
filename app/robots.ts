import type { MetadataRoute } from "next"

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/auth",
          "/settings",
          "/portfolio",
          "/activity",
          "/watchlists",
          "/_next/",
        ],
      },
    ],
    sitemap: `${process.env.NEXT_PUBLIC_SITE_URL ?? "https://stock-market-app-lyart-chi.vercel.app"}/sitemap.xml`,
  }
}
