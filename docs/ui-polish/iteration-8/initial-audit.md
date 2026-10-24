# Initial audit — Iteration 8, 24 October 2026

| Surface | Initial issue | Resolution planned |
| --- | --- | --- |
| Shared account gate | Auth bootstrap looks signed out; account errors use quote error state and retry only refreshes quotes | Independent account status/error/retry and contextual skeletons |
| Empty Orders/search/generic lists | Text only, without icon or primary recovery action | Contextual icon and one actionable recovery |
| Loading states | Generic three-row placeholder in differently shaped screens | Screen-aware skeleton geometry |
| Charts | Canvas-only detailed values; portfolio accessibility layer wrapped in image semantics | Collapsed keyboard-accessible local data table |
| Toasts | Mobile top toast can obscure a focused content control | Focus-aware non-obscuring placement while retaining Undo |
| Global error | Unsupported claim that saved account data is safe | Honest actionable failure text |
| Shared controls | Composed trigger slots can bypass touch-target selectors; transitions use all | Audit rendered controls, targets, focus, explicit transitions and reduced motion |
| Coverage | Timestamp without detail tooltip | One muted status line and keyboard-accessible details |
| Orders | Long names/keys and wide numeric table need overflow/geometry checks | Contained scrolling, titles and tabular numeric alignment |
| Browser cache regression | 1500ms reload deadline conflates cache access and dev hydration | Hold network until cached rendering is verified; retain cached-selection performance assertion |

Before screenshots use existing deterministic local market/account fixtures. No hosted migration or brokerage operation is part of this work.
