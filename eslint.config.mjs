import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: [
      "components/stox/provider.tsx",
      "components/stox/workspace.tsx",
      "components/stox/market-workspace.tsx",
      "components/stox/auth-page.tsx",
      "components/stox/screener-page.tsx",
    ],
    // These client boundaries hydrate external browser storage/auth and reset
    // request state when the selected instrument/URL changes. Auth and screener
    // were extracted from market-workspace. Other hook checks stay on.
    rules: { "react-hooks/set-state-in-effect": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-e2e/**",
    "test-results/**",
    "playwright-report/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
])

export default eslintConfig
