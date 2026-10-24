# Iteration 7 initial audit

Captured before implementation, 23 October 2026. Scope: STOX_UI_POLISH.md section 9.5.

| Element | Initial violation | Implemented resolution | Severity |
| --- | --- | --- | --- |
| Query/database | Fixed 20-row pages; missing direction, ratio sorts and financial-availability filtering; page-local adapter sort could override SQL | Validated optional contract, ordered SQL before pagination, deterministic ties, ordered JSON | Critical |
| Defaults | All exchanges and alphabetical sorting | Screener canonical defaults: NSE, volume descending, 50 listings; legacy API/Explore defaults retained | Moderate |
| Heading/presets | Introductory copy, copy text button, verbose preset rules | One title, labelled copy icon, single deselectable pill chips with rule tooltips | Moderate |
| Filters | Extra search, several filter rows, Apply action | One desktop row; responsive advanced sheet, immediate discrete and 300ms numeric changes | Moderate |
| Filter state | Poor visibility/removal of active rules | Readable removable chips, legacy query chip, contextual Clear all, inline validation | Moderate |
| Results | Missing local column settings and complete sortable semantics | Toolbar, local column visibility, keyboard header sorting with aria-sort | Moderate |
| Listing table | Duplicate company listings not grouped, generic geometry and no missing-ratio explanation | Page-local ISIN grouping with separate exchange values, 56px rows, 260px company column, sticky headers, ratio tooltips | Moderate |
| Pagination | No configurable size or labelled page navigation | Listing-based ranges, 25/50/100, bounded page input, previous/next | Moderate |

Token baseline: audit-before.json. Before screenshots: before-{dark,light}-{360,768,1280,1920}.png. Earlier iteration artifacts are preserved.
