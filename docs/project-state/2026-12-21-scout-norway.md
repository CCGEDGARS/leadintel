# Norway buyer investigation · 21 December 2026

Same ten-company Ercon input and roles as [Scout 2.5](2026-12-21-scout-25.md). Staging used authenticated fixture sessions, SQLite job storage and live public websites. No live company discovery, paid fallback, enrichment, mailbox validation or sending. The scoring script is unchanged.

## Why seven firms were missing

- IMTAS published /ansatte but /kontakt used its last allowed read. Rank staff links first, including Nynorsk. IMTAS and Tromek list multiple entities. Only show directory links and role categories for review, never assign their staff to a parent by domain. The exact employer check remains in force.
- Vestlandske Industrimontasje printed a linked legal name on two lines. Check both homepage links and independent full name. The contact block gave names without job titles. Reject phone numbers and emails in place of titles.
- Miretu showed management, ownership and sales. Drammen and Dagestad had general contact details. No qualifying title was established from these pages.
- The fixed replay blocked every query string. A [separate 3TS run](https://leadintel-scout-staging-c0mwqlo82-ccgedgars-projects.vercel.app/report.json) admitted only the observed contact link with page_id=49. Scout read it and skipped the guessed path. The page showed ownership, sales engineering and installation, without a qualifying target. A procurement mention in service text is insufficient.
- Public index failures left gaps. No external person cleared review. This is limited evidence about these sites, not a population-wide finding.

## Recovery and measurement

Varia sometimes returned no readable result at the three-second deadline. A separate probe succeeded in about two seconds. Allow up to five seconds for Norwegian directories inside the existing total timeout. A run with a successful homepage could stop after three relevant names without a single channel. Try one queued contact link from that page within the reader budget. The upstream three-second limit remains for homepages.

A [development replay](https://leadintel-scout-staging-3e1kv24lx-ccgedgars-projects.vercel.app/report.json) still dispatched /kontakt before /ansatte once, despite sorting. Dispatch the highest priority staff directory alone before other queued reads. Varia lost both reads on repeat. If a previously successful Norwegian route times out, retain an eligible same-workspace, same-CRM, same-company, exact-URL receipt up to 30 days old with its original timestamp and a recovery diagnostic. The current reader version and employer checks still apply. Do not recover from a refusal, cancellation or ambiguous provider outcome. A [forced timeout on Sirevåg](https://leadintel-scout-staging-41vffcnv7-ccgedgars-projects.vercel.app/report.json) triggered recovery and retained ten staff records through reopen. This was an injected failure on a live first pass.

Rollback by reverting the Norway change. No migration or writes to production. Old clients can ignore the optional directory pointers.

## [Final protected replay](https://leadintel-scout-staging-9u0e27snz-ccgedgars-projects.vercel.app/report.json)

| Measure | 2.5 first / repeat | Norway fix first / repeat |
| --- | --- | --- |
| Seconds | 32.86 / 15.41 | 30.85 / 13.45 |
| Employers with relevant titles | 3 / 3 | 3 / 3 |
| Relevant people | 14 / 12 | 12 / 14 |
| Relevant people with a published channel | 8 / 10 | 8 / 10 |
| Employers with a reachable relevant person | 1 / 2 | 2 / 2 |
| Employer read attempts | 23 / 10 | 24 / 10 |

Two additional mixed directories in both passes. Neither counts as buyer coverage. Both runs retained the CRM identity, people and review on reopen for all ten jobs. All remained in needs_review. No evidence of increased employer coverage or confirmed purchasing authority. Timing is observational. Zero metered provider credits and no outbound records. Infrastructure cost unknown.

Local final checks passed 117 targeted backend tests. Customer checks passed 198 tests and two Chromium persistence cases. The earlier broader backend run passed 396 before the final timing and recovery edits. No production release or customer-account verification.
