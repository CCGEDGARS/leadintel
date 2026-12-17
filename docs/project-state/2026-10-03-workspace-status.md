# Workspace status — 3 October 2026

User replenished Firecrawl credits and requested red only for provider billing issues, with yellow for other attention items. Sidebar and drawer are now Workspace status, replacing generic error-count language.

Red: confirmed provider credit exhaustion, payment/billing limits, or a managed proxy HTTP 402. Yellow: failed/partial/stalled work, runtime problems, unsaved data, required unfinished steps, broken configured connections and unavailable status checks. Optional unconfigured tools remain neutral; missing Hunter becomes yellow when automatic delivery requires it. Summary counts billing issues separately from other attention items. Green means no current detected issues, not a claim of completed research or successful sending.

Recheck tools forces a service status verification despite the normal polling cooldown. Firecrawl's positive verified credit balance records recovery; zero records exhaustion; missing/unknown balance cannot clear a billing failure. Authentication success alone does not establish credits for providers without a balance check. Successful subsequent provider requests continue to clear their own audit-backed credit alerts. Historical saved search HTTP 402 entries do not reintroduce a red alert after current provider status is available. Failed checks retain confirmed billing alerts and add yellow status-unavailable guidance. Cross-workspace provider alerts are scoped and reset.

Yellow items remain actionable and can still block the affected task. Replenished credit does not complete previously failed research; retry unfinished checks separately. No real provider recheck, billing change, research, workflow activation or outreach was performed on the user's behalf in this change.

Regression coverage: billing vs transient rate limits; task, runtime and required-step severity; optional missing vs required/broken tools; managed billing; recovered billing with retained historical failure; forced recheck and workspace isolation; verified balance known/unknown/zero behavior. Production requires exact-SHA CI, deployment, health and smoke proof plus changed asset parity.

## 17 December 2026 · Provider status and save guidance

A single busy flag allowed an unfinished request to suppress every later check. A current result still caused historical research and discovery to be parsed on every render. On the controlled empty-cache fixture 20 refreshes performed 60 historical key reads before the fix and zero after it. This measurement is independent of the long saving indicator observed in the customer workspace. It does not explain that delay.

Use a separate in-flight request per signed-in account and workspace. Bound automatic status reads at 15 seconds and the explicit multi-provider verification at 45 seconds. Abort superseded requests, discard late responses and retain the last confirmed issues on failure. Passive checks wait 30 seconds after each outcome. Manual verification can replace a passive check and repeated clicks join that verification. The browser deadline does not guarantee cancellation of upstream work.

Use the actual sync budget when provided. A transfer failure alone does not establish a 500 KB workspace limit. Preserve edits and avoid recommending deletion. The visible status control mirrors the drawer's open state. See the attention provider, workspace status, monitoring and topbar tests. No changes to stored workspace records, provider configuration, research execution or sending.
