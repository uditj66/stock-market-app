import { defineConfig, devices } from "@playwright/test"
const port = Number(process.env.STOX_E2E_PORT ?? 3100)
export default defineConfig({
  outputDir: process.env.STOX_E2E_OUTPUT ?? "test-results",
  testDir: "./tests/browser",
  fullyParallel: false,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    command: `"${process.execPath}" node_modules/next/dist/bin/next dev --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180000,
    env: {
      STOX_E2E: "1",
      NEXT_PUBLIC_SUPABASE_URL: "https://stox-fixture.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_fixture",
      SUPABASE_SERVICE_ROLE_KEY: "",
      UPSTOX_ACCESS_TOKEN: "",
      NEXT_PUBLIC_LIVE_FEED_ENABLED: "true",
      NEXT_PUBLIC_LIVE_FEED_URL: "wss://stox-feed.example/test",
    },
  },
})
