import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  typescript: { tsconfigPath: process.env.STOX_TSCONFIG ?? "tsconfig.json" },
  distDir:
    process.env.STOX_E2E === "1"
      ? (process.env.STOX_E2E_DIST_DIR ?? ".next-e2e")
      : ".next",
  // The development indicator covers the first mobile tab in browser tests.
  devIndicators: process.env.STOX_E2E === "1" ? false : undefined,
  images: {
    remotePatterns: [
      // Add external image domains here as needed, e.g.:
      // { protocol: 'https', hostname: 'logo.clearbit.com' },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-XSS-Protection", value: "0" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ]
  },
}

export default nextConfig
