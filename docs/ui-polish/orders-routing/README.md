# Orders routes and layout QA

Implemented routes: `/activity`, `/activity/all`, and `/activity/<order-id>`. History filters remain query parameters. Older view/selection query URLs redirect to the canonical routes. Notification links use the details route.

Validation:

- 265 unit/API/database tests passed across 39 files.
- 22 targeted desktop/mobile browser scenarios passed across corrected runs: existing paper-order and notification behavior, new routes, multi-date column measurements, company-link color, search input outline/height, row versus checkbox/menu interactions, hover/click menus, cancellation footer, Calendar, pagination and return focus, refresh, legacy redirects and unknown orders.
- Open orders, history, and order details were checked in dark/light at 360, 768, 1280, and 1920px. Each screenshot state passed computed contrast and page-overflow checks.
- Final lint, TypeScript and production build passed.

The synthetic browser fixtures demonstrate UI behavior and do not establish live provider execution latency. No trading API or database migration changed in this iteration.

Representative previews:

- [History, dark desktop](orders-history-dark-1920.png)
- [Details, dark desktop](orders-details-dark-1920.png)
- [Details, light mobile](orders-details-light-360.png)
- [Date filters, mobile](filters-mobile.png)
