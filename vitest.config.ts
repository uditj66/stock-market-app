import { defineConfig } from "vitest/config"
import { resolve } from "node:path"
export default defineConfig({
  resolve: {
    alias: {
      "@": resolve("."),
      "server-only": resolve("tests/server-only.ts"),
    },
  },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 15000 },
})
