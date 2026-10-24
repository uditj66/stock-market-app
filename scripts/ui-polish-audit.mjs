import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs"

// Counts occurrences, not lines. Palette declarations in :root/.dark are the
// source of truth and are deliberately excluded from hardcoded-color counts.
const files = [
  "app/globals.css",
  ...readdirSync("app")
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => `app/${f}`),
  ...["components/stox", "components/ui"].flatMap((dir) =>
    readdirSync(dir)
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => `${dir}/${f}`)
  ),
]
const allowed = new Set([0, 1, 2, 3, 4, 6, 8, 12])
const totals = { hardcodedColors: 0, offScaleSpacing: 0, oneOffRadii: 0 }
const details = []
for (const file of files) {
  let source = readFileSync(file, "utf8")
  if (file.endsWith(".css"))
    source = source.replace(/(?:^|\n)(?::root|\.dark)\s*\{[^}]*\}/g, "")
  const counts = {
    hardcodedColors: (
      source.match(
        /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\([^)]*\)|\b(?:bg|text|border)-(?:black|white|red|green|emerald|blue|slate|gray|zinc)(?:-\d+)?\b/g
      ) ?? []
    ).length,
    offScaleSpacing: [
      ...source.matchAll(
        /\b(?:p[xytrbl]?|m[xytrbl]?|gap(?:-[xy])?)-(\d+(?:\.\d+)?)\b/g
      ),
    ].filter((m) => !allowed.has(Number(m[1]))).length,
    oneOffRadii: (
      source.match(
        /rounded-\[(?!var\()[^\]]+\]|border-radius:\s*(?!var\()[\d.]+(?:px|rem|%)/g
      ) ?? []
    ).length,
  }
  details.push({ file, ...counts })
  for (const key of Object.keys(totals)) totals[key] += counts[key]
}
const report = {
  scope:
    "app/globals.css, app/*.tsx, components/stox/*.tsx, components/ui/*.tsx",
  method:
    "Literal color occurrences outside theme blocks; Tailwind padding/margin/gap outside 0/4/8/12/16/24/32/48px; arbitrary radius declarations. Dimensions, chart geometry, negative positioning and borders are not spacing.",
  totals,
  details,
}
console.log(JSON.stringify(report, null, 2))
if (process.argv[2]) {
  mkdirSync("docs/ui-polish/iteration-1", { recursive: true })
  writeFileSync(
    `docs/ui-polish/iteration-1/${process.argv[2]}.json`,
    JSON.stringify(report, null, 2) + "\n"
  )
}
