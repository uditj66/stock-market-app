import type { MetadataRoute } from "next"
export default function sitemap():MetadataRoute.Sitemap {
 const base=process.env.NEXT_PUBLIC_SITE_URL??"https://stock-market-app-lyart-chi.vercel.app"
 return [{url:base,changeFrequency:"daily",priority:1},{url:`${base}/screener`,changeFrequency:"daily",priority:.9}]
}
