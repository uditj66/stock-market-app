# Web Interface Guidelines review

Reviewed against the current [Vercel Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md), using the installed Base UI/shadcn primitives and Vercel React Best Practices. Next.js's installed accessibility/error-handling documentation was read before implementation.

| Guideline area | Implementation / evidence |
| --- | --- |
| Semantic navigation | Search results are actual Next links, including their rendered role; company row links remain independent of bookmark/remove actions. |
| Keyboard and focus | Existing Base UI dialog/sheet/menu/tooltip behavior retained; keyboard-only search → research → save → paper-order journey; Escape/restoration and chart disclosure tests. |
| Loading and errors | Screen-shaped skeletons; auth observation separated from account loading; actionable independent account retry; cached data retained; unsupported global-error assurance removed. |
| Focus visibility and obstruction | Semantic focus ring, bounded overlays, focus-aware toast placement, safe navigation clearance and local table scroll regions. |
| Touch and responsive layout | Rendered target measurements at mobile sizes, 44px minimum controls and expanded small-control hit areas; four widths and 640×500 equivalent reflow. |
| Contrast and unavailable values | Computed composited color measurements in both themes; stronger semantic control borders and opaque hover colors; Recharts axis ticks now use the muted semantic token. Missing values remain distinct from zero. |
| Motion | Explicit transition properties replace `transition-all`; existing reduced-motion overrides verified. |
| Data and performance | Chart code remains dynamic; disclosure uses loaded arrays and local 25-row pagination; no additional historical requests. Cached selection performance assertion retained with deterministic network gates. |
| Feedback | Existing mutation toasts reused, single Watchlist Undo preserved, auth instructions persistent, copy feedback remains inline. |

Review scope is the implemented UI and deterministic fixture states. Physical-device, actual browser zoom and assistive-technology review remain on the manual checklist. No API, schema, route, SDK or order-execution changes were introduced for this iteration.
