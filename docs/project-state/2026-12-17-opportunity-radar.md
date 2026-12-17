# Opportunity Radar

## Operation

In Profile, open Website Scanning → Monitor websites → Opportunity Radar → New Opportunity Radar. Existing monitors remain available. Enter up to 20 public URLs and one alternative phrase per line, or describe the trigger and review AI suggestions. The optional lookup uses the connected research provider with one possible fallback and at most one writing request. Only returned source URLs are candidates. A suggestion is never proof a page is readable. Selected workspace skills shape the editable opening during setup. Fixed mode substitutes named fields into the saved format without editing masters.

Save a paused draft, test the first public page and activate separately after Strategy approval. The page test is evidence for that page only. Choose direct page reads for a specific board. Indexed searches may be incomplete. Each source or query establishes a baseline on its first successful check per configuration revision. The allowance caps requests per run, including failed attempts. Direct reads rotate. Provider credits and money may differ from operation counts. Hourly and six-hour schedules follow the existing hourly worker and can run late under load. Use History to inspect coverage. An unreadable page may require a different listing URL. Repeated failure is visible. No bypass of access restrictions.

## Evidence and controls

Radar uses labeled publication dates or publication metadata. A date without a time is evaluated at midnight UTC. Multi-entry boards need a date per entry. Hearing and deadline dates cannot prove recency. Unknown layouts, unlabeled people and missing fields require review. The manager reports active opportunities, reviews, dismissals and actual queue outcomes per campaign. Replied does not imply a positive reply or meeting.

By default, previews wait for review. Automatic rule activation requires an owner confirmation of the single permitted business address, matching organization, contact evidence URL and saved personal format. Only an enabled scheduled monitor with a new, referenced, dated hiring or custom event on that organization's exact HTTPS domain qualifies. Changes and ambiguous matches require review. The server pins the owner, sender facts, mailbox and format. The existing transport rechecks the exact rendered content, policy, daily limits, suppression, previous replies, duplicate receipts, connection and stop switches. The owner is responsible for a valid permission decision. A URL is not consent. Court Radar monitors are for internal review only. No person lookup or paid contact enrichment runs here.

## Recovery and evidence

No schema migration. Radar options live in workflow JSON. Source progress lives in existing per-run snapshots. A configuration change or pause invalidates pending work. To roll back, pause Radar monitors while the new Worker is still running, verify pending messages held, then revert the release. Preserve snapshots and evidence. An old Worker cannot enforce the Radar contract, so never reactivate these monitors on a downgraded Worker. No change is made to existing classic monitor schedules or grants.

Run backend/test/opportunity-radar.test.mjs, the monitoring baseline and scripts/verify-monitoring-categories.mjs. The controlled Chromium task captures desktop, mobile, and reopened evidence. Its discovery response and source pages are fixtures. The route test exercises the provider adapter with simulated HTTP replies and real SQLite. Before production acceptance require matching release proof, an authenticated pilot on a permitted target, a measured provider receipt, a verified fresh result and an authorized test mailbox. Test work never authorizes real outreach.

## Shared templates and writing at match time

In Step 2 select a saved personal email or use Create a template in My templates. This uses the Step 6 Script Library route and the same workspace and user identity. Older personal formats remain selectable. Templates render as plain text. Review buyer-specific fields before activation. Missing values block delivery.

New monitors default to AI-personalized drafts. The model writes an opening for each new eligible scheduled finding. Fixed uses no scheduled writing requests. AI original drafts need no template and require review. Under an automatic rule the model can only select one of up to four explicitly authorized openings. Delivery still requires an eligible event, an approved recipient, the owner's connected Gmail, workspace delivery enabled and current Strategy approval. The separate workspace delivery confirmation applies across the workspace, including previously approved messages. Existing queues and stopped policies need review. The daily AI limit counts attempted requests per monitor in UTC, including failures, independently of page budgets and sending limits. It is not a currency cap. Repeated reads reuse the saved result. Invalid output, changed templates and exhausted limits require review.

No schema change. Additional fields use existing run snapshots, findings and workflow JSON. Pause these monitors and check held messages before rollback. Never enable their schedules on an older worker.

## Check the language of new Radar drafts before showing them

On 59eef604 a simulated English original passed a Latvian monitor. Language was forwarded alongside the source but the parser validated only shape, size and unsafe text.

Resolve the requested language through the Messages catalogue. Give a trusted instruction and check generated prose for conflicting scripts and vocabulary before keeping the preview. Hold uncertain results for review. Keep fixed wording and authorized automatic choices unchanged. Do not spend a second request to translate.

The language checks are heuristics. They can reject terse or ambiguous text and cannot establish native fluency. The scheduled SQLite regression covers an English response to a Latvian request and a subsequent Latvian draft through reopen. Revert the change to roll back. No historical drafts are rewritten.

## Retry one failed Radar draft from saved evidence

On 59eef604 a failed writing request became a permanent hold. A later source check returned the old error. Automatically repeating that call could spend credits on every check.

Only the monitor owner can confirm one retry on an eligible reviewed-mode finding. Recheck freshness, Strategy, format, role and monitor revision, then reserve the attempt and existing daily allowance atomically. Persist the claim before calling. Interrupted or failed requests still count. A writing-only receipt appears in monitor history and never advances the source cursor or resets source health. No additional source reads, recipient changes or sending.

The existing run snapshot and assessment JSON carry the reservation. No schema migration. The tests cover concurrency, a changed format, refusal, pausing, a repeated failure, daily limits and reopening. To roll back, pause affected monitors, preserve receipts and revert the change. Recheck source coverage before restarting on an older build, since it cannot distinguish writing-only history.

## Hold conflicting Radar drafts across closely related languages

The first language check missed eight of 812 deliberately mismatched pairs in a controlled set of 29 introductions. A second set of short invitations exposed six more mismatches in 812 checks, including Lithuanian accepted as Latvian. Shared words were counted as strong evidence, a Cyrillic letter counted for two languages, and any Han text was accepted for either Chinese writing system.

Check distinguishing words alongside shared vocabulary. Compare Cyrillic clues for all candidates, and check for several different conflicting Chinese characters before holding a draft. Keep shared proper names intact. Test every direction against the same examples. No translation call, message rewrite or change to approved openings.

The examples are synthetic regression cases. They cannot establish accuracy on unseen text. A short passage with only shared words or characters can still be ambiguous. Revert this follow-up for rollback.
