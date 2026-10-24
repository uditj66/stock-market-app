# Manual follow-ups and deployment prerequisites

These checks are explicitly outside the automated acceptance boundary agreed for iteration 8. They are not reported as passed.

- [ ] Actual browser-menu 200% zoom at a 1280×1000 browser viewport. Automated testing uses a **640×500 CSS viewport**, equivalent in available CSS space, and is not actual browser zoom.
- [ ] Physical Android and iOS devices: browser chrome, software keyboard, safe-area insets, touch accuracy, rotation and toast positioning.
- [ ] Screen-reader walkthroughs with NVDA/Chrome and VoiceOver/Safari, including dialogs, sort announcements, live feedback and chart data tables.
- [ ] Hosted production performance and live-market freshness during an open Indian market session. Deterministic browser fixtures do not establish live accuracy.
- [x] User confirmed on 24 October 2026 that the migration was applied before authorizing the code push. Hosted database state was not independently rechecked in this task; the iteration 8 acceptance run itself did not apply a migration.

Automated contrast sampling is scoped to rendered text, control icons/borders and representative interactive states. It is not a certification of application-wide WCAG compliance or every browser/platform rendering combination.
