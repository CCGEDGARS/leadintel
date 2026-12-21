# Scout automatic recovery · 21 December 2026

Built on the subsidiary review branch (#1377). This is a per-company adaptive policy for Scout buyer jobs. It does not tune model weights, change qualification criteria, grant spending authority or deploy changes automatically.

## Policy and rollback

- Use the existing stop target of three distinct relevant, employer-supported names. This is separate from the company fit score, campaign-wide coverage and an independent frozen benchmark. No one-company job can measure recall against unknown contacts.
- While below target, prioritize requested procurement pages and allow one additional unvisited, publisher-linked directory only when fewer than three read tasks exist. Use the same lease, cancellation, public publisher and task ledger checks. Re-read stored German role-first evidence locally. A department label stays a department label. A regional office does not confer procurement authority. Never transfer its shared mailbox.
- Record the before count, retained count, target, route category and prior ranking signal in existing job diagnostics. This is an observation about page usefulness, not a causal estimate. Only recent completed or review jobs with matching workspace, company ID, name, domain, market, requested roles and successful read receipts can inform ranking. Use the newest eligible outcome per category across at most three jobs within 30 days. Prefer supported improvement and demote an unproductive category when alternatives exist. No permanent block. No promotion for failed reads, a missing diagnostic or unconfirmed people. Reapply identity verification on every job.
- Insufficient evidence stays unresolved. No automatic changes to code, models, stored customer preferences, contact permissions or external benchmarks. Existing paid fallback remains separately governed. No migration. Revert this patch to stop using these optional diagnostics.

## Evidence

[German staging replay](https://leadintel-scout-staging-c6gvc1jkj-ccgedgars-projects.vercel.app/report.json) against the [2.6 baseline](https://leadintel-scout-staging-8kmai2ffw-ccgedgars-projects.vercel.app/report.json). Same ten fixed employers and six requested roles with live websites in isolated, authenticated SQLite fixtures. Metered providers blocked. The company list is supplied, so this does not evaluate discovery.

The first development attempt exhausted the read allowance before finding the purchasing page. Reserving the first available slot for procurement reached it. Duplicate language variants then suppressed an identical card and role serialization masked its score. Verify each page separately, reject conflicting titles, collapse identical copies and normalize both saved and in-memory role formats.

The final run retained one central purchasing contact at Züblin on both passes with no personal channel. The repeat loaded a positive procurement signal and three negative category signals. All 20 jobs reopened with identity and review preserved. No confirmed purchasing authority, no accepted personal channels, all still require review. The unchanged historical scorer misses German department labels and reports 0/10 both before and after. Separate German functional coverage was 0/10 → 1/10. No frozen score change. Timing 19.262/10.375 s → 18.523/11.315 s. Employer read attempts 22/6 → 23/11. Zero paid credits and outbound records. Infrastructure cost unknown. No speed improvement established. An unlinked directory such as Osterholt's remains an open discovery problem.

[Norway staging replay](https://leadintel-scout-staging-1ulopc2zy-ccgedgars-projects.vercel.app/report.json) on the same ten employers as #1377. Direct role coverage held at 3/10 on both passes. Scout retained 12 then 14 people, including 8 then 10 with published channels, down from 10 on the first baseline pass. Timings increased from 30.800/13.754 s to 34.488/19.538 s. Employer read attempts were 24/11. All 20 jobs reopened with identity and review preserved. All still require review. Zero paid credits and outbound records. Investigate channel retention and repeat latency before rollout.

Local verification passed 80 targeted backend tests, 198 customer tests and two authenticated CRM reload cases. The staging fixtures exercised real sites with isolated persistence. Production release and customer acceptance remain open.
