# Decisions log

What was decided, by whom, and why. Newest first. Each entry links its PR or commit. The full history from git and PR discussions is still to be rebuilt (manual section 10, step 2).

## 2026-12-26 — A list can check only the websites its owner names

The owner asked for a score check of 64 Danish companies that had been sorted by hand from their front pages, and of nothing else. A list always searched beside what it was given and read the saved pages of earlier lists first, so it could not be held to a set of sites. A list started by the workspace owner with `onlySites` (up to 100 websites) now reads and checks those sites only: no search plan, no search, no contract winners, no second tries. Sites the workspace already kept are left out. The list ends as incomplete with "Every named website is checked. No search was run." when the last one is judged, or as complete when the requested number is reached. Every check is the ordinary one, so nothing weaker is kept. The form does not show the option.

## 2026-12-26 — The website scan may ask a paid search when the free one refuses us

Edgars, 26 Dec 2026 (card): "Yes, up to $0.15 a scan". The scan's free index (DuckDuckGo) refuses our server, so the managers it found stayed on "needs review". A scan the workspace owner starts with `paidSearch` asks the search the buyer searches already pay for (about $0.005 a search), only for a query the free index failed on and at most 30 times a scan; the scan keeps the count (`paidSearches`, `paidSearchUsdMicros`). It is off for every scan that does not ask for it, until one test on one company has been reported.

## 2026-12-26 — The search engine finds companies by itself and gives them to lists

Tested on Denmark with the 1,001 sites it had read. Asked for steel halls and turnkey building, none of the first 50 companies was one the lists had refused for its kind and 23 were ones they had kept. With the three trade words learned from the kept companies ("stål", "smede", "montage"), the sites carrying two or three of them had been kept 103 times and refused 32; those with one or none, 65 and 154. Three changes follow from that:

- **It follows links one step.** The sites of the market maps named 782 Danish addresses nobody had met: customers in references, partners, suppliers. They are read like any other site, free and with robots.txt. Only a plain address with the country's own ending counts, an address named by more than three sites is taken for an agency or a portal and left, and what a list judged to be no company's site is not read. A found site's own links are not followed until a list has met it, so the engine grows around what customers found and not across the web.
- **Its finds go to lists.** Every hour the companies a workspace has never met and whose pages carry at least two of its trade words are put in its market map as found and unread, up to 50, marked `site_index`, while few sites wait. A list checks them like any other company. The other workspace's scores and names stay where they were: only the public address crosses.
- **The hourly sorting uses the pages it holds.** 515 Danish sites waited for a likeness score at 160 site reads an hour while the engine already held their front pages. A held page is now scored without opening the site.

Not measured yet: how many of the linked sites are companies of the right kind, and how many of the offered ones a paid list keeps.
- Later the same day: of the first offers 1 of 10 in Denmark and 3 of 11 in Germany were web or advertising firms, linked from the foot of their clients' sites and naming those clients' trades. A site whose front-page title names that business (webdesign, reklamebureau, Werbeagentur, online marketing and the like) is no longer offered, unless the workspace's own trade words name it (`siteMaker` in site-index.js).
- 26 Dec, third step: trade bodies, chambers, magazines, portals, fairs, schools, named web shops and separate careers sites were about 27 of 184 German and 4 of 48 Danish sites the trade words still named. `noBuyer(title, domain, words)` leaves them out by the front-page title or the address; a workspace whose own trade words are such names keeps them. Checked first on about 1,900 front pages that lists had judged: the words named 44, none a kept company. Measured and NOT built: a stricter word count (two words on the front page loses a quarter of the kept companies for 4 points of precision), a shopping basket on the front page (20 judged sites, one kept company and makers with web shops among them), a size limit (lists keep large contractors). Consumer shops without "shop" in their name and very large groups are therefore still offered; the list's own check refuses them.
- 26 Dec, fourth step: the engine asks with the words the sorter learned, not with the trade words made for Apollo. `engineWords(model)` (company-site-kinds.js) takes words on at least one kept front page in eight that stand there at least 3.5 times as often as on refused ones (refused side counted with three pages more); with six or more of them `unmetSites` matches whole words and wants three. Measured on the judged sites of edgars-latvia before building: Denmark, two of three trade words named 117 of 189 kept and 42 of 168 wrong-kind companies; two of the nine learned words 146 and 34; three of them 89 and 16. Germany (small sample): 40 of 56 and 8 of 28 became 38 and 4. Three was chosen for the share of right companies, at the price of fewer suggestions (Denmark's unmet pool: 50 named before, 15 now). The numbers are in-sample: the words were learned from the same judged pages. Trade words stay for Apollo and as the fallback while fewer than six words are learned.
- 26 Dec, fifth step, after an outside review (GPT 6.3, shared by Edgars 09:17 UTC) of main 028c05f. Three of its points are about the engine. (1) Real: `own_or_reference_site` stood among the refusals that say "no company's site", which are shared by all workspaces, so a seller's own site and its reference customers were never read for anyone (7 addresses in the live map, all of one workspace; real companies such as steel firms). It is out of that list; the seller's own market map already keeps them from that seller. (2) Risk, not a fault today: sites waiting to be read were taken in the order of their addresses across all countries. Nothing was waiting (4,000 sites read in eleven hours), but the countries now take turns and the run reports `waiting`. (3) Right: the fourth step's numbers were in-sample and three words cost too many kept companies. Measured again on sites the words were not learned from (five parts, twenty shuffles, edgars-latvia): Denmark, three words name 35% of 198 kept and 8% of 238 wrong-kind companies (78 right of 100 named), two words 61% and 17% (75 of 100); Germany, 73% of 56 and 21% of 37 (84 of 100) against 82% and 33% (79 of 100). The words themselves change between parts (in Denmark only erhvervsbyggeri, stålkonstruktioner and altaner are learned nearly always). So three-word companies are offered first and, when fewer than an hour's share are left, those with exactly two, marked `via: site_index_2` so that lists' verdicts can be counted per group. First live run of the three-word rule (10:01 UTC): Denmark 9 offers, about 6 the right kind; Germany 25, about 12 wrong (software, web, transport, shops), no better than before. Cause: the German words are everyday words ("alles" on 47% of all German sites held, the others on 18 to 29%; the Danish ones on 6 to 15%). A learned word on more than three sites in ten of a country now counts for nothing (`COMMON`, from 200 sites): held out, Germany 84 to 93 right of 100 with 62% of the kept found, Denmark unchanged; Germany's three-word pool falls from 157 to 14. Not solved by any word rule: Denmark's unmet pool is small (of 539 read sites nobody has met, 16 carry two or more learned words), so more Danish suggestions need more sites, not a looser rule.

## 2026-12-26 — Annual accounts of Danish companies, read one company at a time

Edgars asked for as much free company information as possible. The Danish Business Authority offers filed accounts free to other systems, commercial use included ([guide](https://datacvr.virk.dk/artikel/system-til-system-adgang-til-regnskabsdata), terms "Vilkår for brug af danske offentlige data"). The server that holds the files, regnskaber.virk.dk, carries a robots.txt that turns all robots away. Edgars was shown both and chose: read them, one company at a time.

- `backend/src/company-accounts.js` reads at most 10 kept Danish companies an hour, one after the other, outside any search. It is an exception to the robots.txt rule for this one server only; every other reader keeps the rule. Reading all filings at once is not part of the decision.
- A 401 or 403 stops all reading for a month. Two companies in a row without an answer end the hour's run. A file read once is not asked for again.
- Kept: revenue, gross profit, result, equity and staff of the two latest years, the period and the file's address. No names of people. A figure given twice with different values is left out.
- The table `company_accounts` is shared by all customers, one row per register number, and holds nothing about who has the company on a list. It takes nothing of a workspace's storage.
- No filing is shown as "none filed"; no answer from the service is shown as nothing at all.

## 2026-12-25 — Scout has its own search engine, and its public pages are shared

Edgars asked for a search engine of our own, built for any country and tested on Denmark. The main pages of company websites (what they do, projects, about, staff, contact; up to eight a site) are read with our own free reader every month and kept with all their words (`backend/src/site-index.js`).

- They live in a database of their own, `leadintel-site-index`: it grows with the markets and not with a customer, takes nothing of a workspace's storage, and keeps search tables out of the main database, whose export must stay importable. Its migrations are in `backend/migrations-site-index` and the deployment applies them with their own ledger.
- Edgars chose to share these public pages between all customers. Scores, states, lists and names a workspace gave stay in its own market map and are never shown to another.
- robots.txt is followed. A site that refuses us is left alone for a month and its saved pages are deleted. LinkedIn pages and Brave results are never stored here.
- The engine only answers questions. No company is accepted, refused or scored by it.

## 2026-12-21 — [Scout below-target recovery](project-state/2026-12-21-scout-recovery.md)

Learn bounded page-category preferences from scoped job receipts. Record misses without changing source criteria, company scores or paid permissions. Keep the three-person operational target distinct from frozen benchmark results.

## 2026-12-21 — [Norway employer attribution](project-state/2026-12-21-scout-subsidiaries.md)

Retain the original parent-company scoring rules. Present related employers separately with source links. Keep city-based inferences out of outreach and suppress their channels. No paid calls or migration.

## 2026-12-21 — Norway buyer directories

Prioritize published Norwegian staff links. Keep mixed-employer role categories and links separate from people and channel evidence. Allow one queued employer contact page for a name-only homepage within existing page limits. Preserve a separate numeric-link check and the original score. [PR #1376](https://github.com/CCGEDGARS/leadintel/pull/1376)

## 2026-12-21 — [Scope Scout to one authorized workspace](project-state/2026-12-18-scout-shadow-integration.md)

Proposed successor to [#1363](https://github.com/CCGEDGARS/leadintel/pull/1363). Use a local plan and an independently configured first index, with metered Firecrawl recovery for missing coverage only. Keep the ordinary path as rollback. Keep the first-party dossier scope separate from broader research and request exclusions only on a partial list’s recovery search. This change carries no opt-in. Before publishing, coordinate overlapping Companies code with #1362, #1318 and #1054, Buyers code with #1108 and #1021, and shared logs with #1350 and #1351. Keep their changes separate and recheck main before merge.

Let a scoped request for ten companies use all ten positions in the first search. A remaining gap can use one ordinary Firecrawl page of up to ten results, within the same two-credit reservation. Keep the smaller pilot settings, the ordinary OpenAI ceiling and the independent review intact. Still require approval and exact live receipts.

Keep business registries and social profiles as discovery leads. Before a Buyer card can establish employment, compare complete legal names and check the dates of the enclosing roster section. These checks run only in the scoped route.

## 2026-12-17 — [Keep the open buyer card during idle startup checks](https://github.com/CCGEDGARS/leadintel/pull/1361)

Let navigation own the first draw. Treat a background status GET as passive until it observes live research. A new revision, independently recovered buyer or changed contact still refreshes the UI. Keep synchronization restrictions visible through resolution. Recheck ownership before saving and combine CRM repairs for at most 250 ms while retaining the existing cross-tab writer. Share parsed seller data only inside a synchronous presentation and recheck the storage text. No schema, pricing, research authorization or delivery changes.

## 2026-12-17 — [Hold conflicting Radar drafts across closely related languages](https://github.com/CCGEDGARS/leadintel/tree/gem/radar-language-overlap)

Check distinguishing words alongside shared vocabulary. Compare Cyrillic clues for all candidates, and check for several different conflicting Chinese characters before holding a draft. Keep shared proper names intact. Test every direction against the same examples. No translation call, message rewrite or change to approved openings.

## 2026-12-17 — [Retry one failed Radar draft from saved evidence](https://github.com/CCGEDGARS/leadintel/tree/gem/radar-owner-retry)

Only the monitor owner can confirm one retry on an eligible reviewed-mode finding. Recheck freshness, Strategy, format, role and monitor revision, then reserve the attempt and existing daily allowance atomically. Persist the claim before calling. Interrupted or failed requests still count. A writing-only receipt appears in monitor history and never advances the source cursor or resets source health. No additional source reads, recipient changes or sending.

## 2026-12-17 — [Check the language of new Radar drafts before showing them](https://github.com/CCGEDGARS/leadintel/tree/gem/radar-draft-language)

Resolve the requested language through the Messages catalogue. Give a trusted instruction and check generated prose for conflicting scripts and vocabulary before keeping the preview. Hold uncertain results for review. Keep fixed wording and authorized automatic choices unchanged. Do not spend a second request to translate.

## 2026-12-17 — [Use the deployment branch history for the update notice](https://github.com/CCGEDGARS/leadintel/tree/gem/release-worker-merge)

Read the first-parent deployment history and keep path patterns literal so removed backend files count. Preserve the shallow-boundary exclusion, exact Worker check and explicit update action.

## 2026-12-17 — [Share the redraw when saved buyer checks finish](https://github.com/CCGEDGARS/leadintel/tree/gem/startup-buyer-render)

Group only startup status reads. Refresh after their observation locks release, with a 250 ms maximum wait for slower neighbours after the first result. Active polling and explicit actions stay immediate. Check the original workspace and retained owner at flush time.

## 2026-12-17 — [Verify an opportunity before using it](https://github.com/CCGEDGARS/leadintel/tree/gem/radar-evidence-recovery)

Use shared evidence and target checks for preview, scoring and revalidation. Keep historical samples explicitly separate. Rank capped boards by publication and show partial coverage. Advance only after a fully attempted failed batch. Offer copy controls for manual drafts. Keep all existing delivery and provider permissions.

## 2026-12-17 — [Separate former employees from current executives](https://github.com/CCGEDGARS/leadintel/tree/gem/buyer-current-role)

Keep the full source title and directory holds. Recognize closed year ranges and explicit departure terms. Separate only two clearly distinct executive abbreviations with a former-role qualifier when matching the current role.

## 2026-12-17 — [Bound workspace reloads during startup](https://github.com/CCGEDGARS/leadintel/tree/gem/workspace-startup-recovery)

Consume one account and workspace scoped reload marker. Stop a second moving revision before the GET snapshot and show the existing recovery control. Pending verification offers a retry after 15 seconds while the workspace stays locked. No schema change or reset.

## 2026-12-17 — Custom Radar evidence (follow-up to #1350)

For reviewed custom Radar drafts only, include at most one short sentence containing the organization and a configured term. Treat it as untrusted evidence. Reject ambiguous identities and obvious contact details. Count the extra prompt in the existing reserve. No new requests, persistent fields or delivery permissions. Rollback removes this context from future drafts.

## 2026-12-17 — Radar scheduled writing budget (follow-up to #1349)

A daily request cap alone treats long prompts and short ones equally. Add an optional estimate for scheduled Radar writing, independent of delivery and source limits. The owner supplies the higher input/output rate in euros per million tokens. Reserve UTF-8 bytes plus 256 wrapper and 520 output tokens at that rate before calling. Retain the reservation on failure and hold on model change. No provider billing guarantee.

## 2026-12-16 — Optional events in profile grading (audit 07)

Core and lookalike fit comes from documented operations. Missing optional events earn no bonus and should not lower fit. A contradictory review may be reconsidered once per task under normal accounting. Keep required signals, triggers, opportunities, explicit refusals and mixed evidence gaps protected. No automatic promotion or change to contact rights. Ported the approach from [#1318](https://github.com/CCGEDGARS/leadintel/pull/1318) onto cba3f76 with stricter handling of mixed reasons.

## 2026-12-16 — Use employee count and turnover as references only (audit 06)

Edgars confirmed on 16 December that both figures are optional. [#1328](https://github.com/CCGEDGARS/leadintel/pull/1328) keeps them visible without changing score, order or eligibility, including legacy Q04 exclusions. Leave unspecified currencies unknown. Preserve independent requirements and sending permissions. No rewrite of saved records. See the [Ercon review](benchmarks/ercon-denmark-targeting-2026-12-16.md) for all 18 cases.

## 2026-12-16 — Denmark benchmark history (audit 05)

Keep the 16 targets approved in [#1322](https://github.com/CCGEDGARS/leadintel/pull/1322) as the active comparison. Use the [18-target snapshot](benchmarks/ercon-denmark-step4-v1.md) from the parent revision for historical comparisons. Run the paired report on new Denmark exports. Leave archived reports untouched. A change in the reference population alone is not evidence that discovery improved.

## 2026-12-16 — Step 4 reference figures (audit 04)

Edgars requested finding 04 against [6f567a2](https://github.com/CCGEDGARS/leadintel/commit/6f567a2a90d649d08f55b2c96ff002e16436c251). Keep the 3 December size policy. Only a clear missing, unverified or out-of-preference headcount or turnover statement qualifies for the exception. Retain the original notes and typed reasons. Mixed and ambiguous evidence still needs review. No change to explicit rejections, scoring, provider budgets or previously saved lists.

## 2026-12-16 — Delivery permissions (audit 03)

Edgars requested finding 03 on [db7c225](https://github.com/CCGEDGARS/leadintel/commit/db7c225ebb62e47474a7ee0733575acbe9d6acb4). Preserve the two existing delivery modes and introduce an independent Worker stop across all outbound mail. No flag changes during rollout. Persist only a digest of the reviewed sequence and mailbox in the existing audit transaction. Never infer approval from a legacy queue entry or overwrite an accepted delivery. Unbound pending steps need owner review. No schema migration. [Permissions, operational stop and rollback](delivery-automation-setup.md).

## 2026-12-16 — Apply the 3 December contact contract to website shortlists
No paid batch is offered or authorized. The free finder always requests zero contact credits, even on a retry. The separate Enrow pattern check has no zero-cost guarantee and is excluded from discovery. Preserve existing receipts and explicit single-buyer reservations. Public-source research is separately metered. Use service.firecrawl_request once per request and leave missing costs unknown. No migration. Reverting this patch would restore the unsolicited spend risk.

## 2026-12-16 — Workspace saving (#1314)
Retain the tab's own comparison baseline across idle callbacks even when shared storage changes. Preserve raw records on a meaningful write. No schema migration. Main ed061c7e also changed discovery-engine.js. Applied the PR hunks without dropping the newer headcount logic. Rollback by reverting the PR. Verify on a sanitized full workspace and check the authenticated revision before claiming production success.

## 2026-12-16 — Buyer review journey cleanup
Job [152468004077](https://github.com/CCGEDGARS/leadintel/actions/runs/49523244254/job/152468004077) logged test 2 then silence until cancellation. The fixture close hook ran before browser close, so an incomplete request could keep server.close waiting on its own client. A launch failure also leaked the first server. Close the browser first, release held reads and close fixture connections on teardown. step5-fixture-close.test.mjs reproduces a blocked request body and now exits. This establishes a hang mechanism, not the socket state of the historical runner.

## 2026-12-10 — Scan buyers: a website that names nobody is a finding, not a failure
- **Decided by:** Edgars' audit ask (10 Dec 2026); live check of nordisk-staal.dk showed the site publishes no named people anywhere, so "No readable staff cards" was correct but read as a broken scan.
- **Decision:** when the staff-directory check completed and found no cards, the scan panel says the website was checked and publishes no staff names, and that listed people come from Apollo Free, the business register and public web search with their sources. The retry button stays, relabelled "Check the website again". A directory that could not be read keeps the original wording.
- **Why:** the user must be able to tell "this company hides its people" from "LeadIntel failed", or every no-staff site looks like a bug.

## 2026-12-10 — Buyer profile: five status chips; grey email/phone chips start the paid lookup
- **Decided by:** Edgars (10 Dec 2026, Rebuild buyer shortlist thread).
- **Decision:** an opened buyer profile from the website scan leads with five chips — first name, surname, work email, work phone, LinkedIn. Green = found by free research, with its source; amber = free checks still running; grey = not found, and for email and phone the chip itself is the explicit paid click (Apollo first, then Treg), routed through the same handlers as the Paid email / Paid phone buttons. Name chips never start a paid lookup; the LinkedIn chip's action is the free Refresh. While the full name is unresolved, the paid chips stay locked and the reason is shown under the strip.
- **Why:** the five facts the user needs were spread across text rows; "none published" text looked like a dead end instead of an actionable state. The chip click is still one explicit paid approval per person per channel, so the 3 Dec buyer contact rule is unchanged.

## 2026-12-10 — Step 2 saving model: nothing kept without an explicit Save; Find buyers always searches fresh
- **Decided by:** Edgars (10 Dec 2026, "find buyers start new search each time unless is saved and each step can be saved separately" + agreed proposal).
- **Decision:** a new scan is a draft held in memory and labelled "Not saved"; it is discarded when the tab closes or another scan starts, and only "Save scan" puts it in Saved scans (cap 5; at the cap the user confirms, by name, which oldest scan goes — never silently). Find buyers always starts fresh research: every run gets a unique key (`<scanId>-r<random>`), so the backend's job reuse for {domain, key} can never silently reopen an old result. A finished fresh run shows a "Not saved" strip with "Save buyer research"; saving stores that run's key on the company row (and saves the scan if it was a draft). Reopening a saved scan restores each company's saved run by its stored key — unsaved runs are gone — including companies whose checkbox was unticked. A restored run is labelled "Saved result from <date/time>". Paid e-mail and phone contacts keep saving to CRM automatically, because paid data is never bought twice.
- **Why:** Edgars was misled twice by silent persistence — a "new research" that silently reopened a saved job with the old elapsed time, and scans auto-saving (and silently evicting) results he never chose to keep. Explicit Save makes kept results a decision; the random run key makes "new search" true by construction; drafts cost nothing to discard because CRM and paid data are preserved independently.

## 2026-12-10 — Scan-page Find buyers: four top-ranked manager cards, rest collapsed
- **Decided by:** Edgars (10 Dec 2026, Rebuild buyer shortlist thread), amending his 2 Dec "one list of ten" spec.
- **Decision:** the website-scan Find buyers panel still ranks up to ten managers, but renders only the four best-ranked as cards ("4 top managers · N found") and keeps the rest inside one collapsed "Show remaining managers (n)" disclosure. Every manager keeps their Open button; parent-company people and former officers stay in their separate groups.
- **Why:** ten open cards hide the four that matter; a correct buyer ranked fifth must stay one click away instead of invisible or drowned.

## 2026-12-09 — Shortlist: estimators rank with purchasing; back-office heads after project people
- **Decided by:** Claude (lead engineer), Ercon Step 2 / Step 5 benchmark work for Edgars.
- **Decision:** in `managementShortlist`, estimating and tender roles (Beregner, Kalkulationschef, Tilbudsansvarlig, estimator, tender/bid manager) score with procurement and production; finance, marketing, HR, IT/BIM and quality heads score below project roles (they stay listed). A workspace's own buyer roles still add their +60 on top.
- **Why:** on contractor sites the estimators request and compare subcontract quotes; the old scoring dropped them (score 0) and put the finance chief above them. The rule is role-based, not Ercon-specific, so other workspaces keep their own preferred roles first.

## 2026-12-09 — Test inbox mode: a test follow-up in the same Gmail thread
- **Decided by:** Edgars ("Build test inbox mode", 9 Dec 2026), to close the last "finished" gate for Ercon: one approved email in a test inbox with follow-up working.
- **Decision:** *Send test email* (Messages and Delivery) can also schedule **one** test follow-up. It is sent by the per-minute scheduler as a reply in the same Gmail thread (In-Reply-To/References, same threadId) after 2–4320 minutes, and is stopped by any reply in that thread. Owner only; never to an address that is a CRM contact, on a CRM company domain or suppressed (checked when scheduling and again before sending); never to the sending Gmail itself (a self-reply cannot be told apart from our own message). Uncertain outcomes are held, never retried. State lives on `gmail_test_messages` (migration 0093), so test traffic never enters campaign, CRM, conversation or suppression tables.
- **Why:** real sends and supervised follow-ups require a CRM contact whose address is on the company's domain and provider- or source-confirmed (`customer/contact-confirmation-policy.js`). A test inbox can never pass that, and loosening it would weaken the guard that protects real prospects. The test path reuses the same Gmail primitives (`buildMimeMessage`, `sendGmailMessage`, `fetchGmailThread`, `normalizeInboundReplies`) as the real follow-up and reply-detection path.
- **Not proven by this:** the CRM-bound guards of the real campaign send and conversation plan. Those stay covered by the existing controlled-Gmail tests.

## 2026-12-08 — Production watch: runtime logs on, scheduled-task and stuck-send alerts
- **Decided by:** Claude (lead engineer), from the 8 Dec roadmap; Edgars approved the no-key improvement batch ("deploy").
- **Decision:** Workers Logs is enabled for `leadintel-api`. A GitHub workflow reads aggregate scheduler receipts and stuck-send counts from production D1 every 30 minutes and opens one issue when something needs a person, closing it when healthy. See `docs/ACCESS.md`.
- **Why:** production runtime logs were not visible (manual §10 gap) and the scheduler receipts were written but never read, so failures surfaced only when a user saw them. A GitHub issue reuses the repo's existing email notifications with no new service, secret or public endpoint.

## 2026-12-08 — Companies list setup: optional settings fold under one line
- **Decided by:** Claude (lead engineer), on Edgars' 4 Dec remark that company search is over-complicated and should not re-ask what Strategy settled; Edgars approved the no-key improvement batch ("deploy").
- **Decision:** the list form shows only companies to find, markets, the Strategy summary (from #1170) and one *More options* line that states what references, industries, register filter and operation limit will do ("Lookalikes: 3 references · Any industry · Register check when needed · Runs toward 10"). Nothing about research, defaults or spend changed.
- **Why:** the form was 11 visible controls and ~1,100 px tall at 1440 px; the defaults were already right for most lists. It is now 3 controls and ~340 px; every option is one click away and its effect is readable without opening it.

## 2026-12-08 — Customer page assets: content fingerprints and long browser caching
- **Decided by:** Claude (lead engineer), from the 8 Dec roadmap; Edgars approved the no-key improvement batch ("deploy").
- **Decision:** the build appends `b=<content hash>` to the end of every local script/stylesheet URL in the customer pages, and `customer/vercel.json` (the live project uses Root Directory /customer) serves URLs carrying `b` as `immutable` for a year. HTML and dynamically loaded files keep the revalidating default.
- **Why:** the customer page loads 114 scripts and stylesheets; each visit asked the server about every one. Hand-bumped query tokens were the only thing protecting users from stale code, so they could not be cached long. A content hash makes long caching safe: any changed file gets a new URL. Local 4G-like simulation: return visit 7.0 s → 1.2 s (HTTP/1.1 local server; production HTTP/2 gain is smaller).

## 2026-12-06 — Layer 3: handoff quality gates between steps, built as code
- **Decided by:** Edgars asked for Layer 3 (5 Dec discussion of process skills, Layers 1–3); Claude chose the form.
- **Decision:** the two step handoffs are checked against a written rubric. Companies → Buyers: official website, quoted fit evidence, evidence review, strong fit (80+), commercial reason, and — when the list has size/turnover/industry criteria — criteria confirmation and register identity (`company-handoff-20261206-v1`, `customer/company-lists.js`). Buyers → Messages: named buyer, role confirmed on an official source, a sourced opening, offer relevance (`message-handoff-20261206-v1`, `customer/research-brief.js`). Shown under each Find buyers button and inside the Buyers Message brief. Advisory only: never blocks, never changes research, spend or which facts a message may use.
- **Why:** Layer 3 was first framed as AI-read skills. Every check on the rubric can be decided from data the app already holds, so it is code: free, tested, and it cannot drift. An AI-read version is only worth adding for judgments code cannot make, and only after it is scored on the Denmark benchmark with an AI key.

## 2026-12-03 (18:01) — Focus: Ercon into Scandinavia, three tasks only
- **Decided by:** Edgars.
- **Decision:** all work serves Ercon's Scandinavian market entry. Only Step 2 (website scan → management people), Step 4 (relevant customer list) and Step 5 (buyers on a selected company). MLK and other customers wait. The MLK → Denmark benchmark (#1156) is parked, not frozen; Ercon → Norway (#1155) is the active benchmark.

## 2026-12-03 — One shared operating manual for all agents
- **Decided by:** Edgars.
- **Decision:** `docs/policies/agent-operating-manual.md` governs Claude, Codex and any other agent. `AGENTS.md` points to it and keeps the detailed feature contracts; the manual wins on conflict unless a later dated owner amendment says otherwise.
- **Why:** the project manual said AGENTS.md was a copy of it, but the two had drifted apart, so different agents were following different rules.

## 2026-12-03 — Merging to main needs Edgars' explicit OK
- **Decided by:** Edgars (manual section 7).
- **Decision:** supersedes the older AGENTS.md line that pre-authorized deployment after testing.

## 2026-12-03 — Buyer buttons: free search, paid clicks, Apollo then Treg
- **Decided by:** Edgars.
- **Decision:** Find buyers and Refresh are free and never start a paid lookup. Find email and Find phone are explicit paid clicks for one person and channel; Apollo first, then Treg only if Apollo finds nothing. Confirmed data is reused.
- **Why:** three documents disagreed (manual: Apollo then Treg for phone; button contract: Treg for email; an earlier note: no paid lookups in the Buyers step). The backend already follows Apollo-then-Treg (`backend/src/additional-contact-services.js`, owner spec 2 Dec 2026); the written rules now match it.

## 2026-12-03 — Safety fixes jump the priority queue
- **Decided by:** Claude (lead engineer), delegated by Edgars.
- **Decision:** a confirmed defect that can email an opted-out person, send to the wrong person, or write into the wrong workspace or list is fixed first, as a small separate PR, then work returns to priority 1 (correct results).
- **Why:** the 3 Dec overnight audit reproduced that a manually recorded unsubscribe is not saved where the send guard checks it (P0), and that an Excel import can land in the wrong list (P1). These are small fixes, and the harm they prevent is legal and reputational, not just quality.

## 2026-12-06 — Event invitations: readiness shown early, required only at Prepare
- **Decided by:** Claude (lead engineer), under Edgars' 3–4 Dec charge to make the flow practical.
- **Decision:** meeting details stay optional when saving an event and choosing companies (unchanged), but the missing ones are named in Profile and in the writer, and *Prepare* is disabled until they exist. Invitation dates are written for people ("10–12 October 2027"); older drafts with ISO dates remain valid.
- **Why:** the flow let users finish Companies and Buyers and only then fail with internal field names. Making the details mandatory up front would slow the common "find companies first" path; naming them early keeps that path and removes the dead end.

## 2026-12-06 — Campaign sending: one confirmation per send action instead of a page checkbox
- **Decided by:** Claude (lead engineer), on Edgars' request "the user has the list of buyers and simply needs to send a tailored message to all of them and each individually". Changes sending UX, so it ships only on Edgars' "deploy".
- **Decision:** *Send all*, *Send now* (one person) and *Queue* each ask once in a dialog that names who gets what and from which mailbox; the "I authorise delivery" checkbox is removed. Approving one person from their own opened card no longer needs the page-level "I reviewed" box (Approve all still does). Nothing else about sending changed: owner-only, approved draft only, confirmed email only, idempotent per person, suppression and identity checks on the server.
- **Why:** the checkbox sat far from the per-person buttons, so a click without it failed with a message at the top of the page; a dialog beside the action is just as explicit and is where the person is looking.


## 2026-12-06 — Step 4: lead pool estimate at the top of a list; one button adds the next best leads
- **Decided by:** Claude (lead engineer), on Edgars' request "disclose the approximate number of potential leads measured by score match … then user press the button and get best scored leads added".
- **Decision:** the estimate comes only from the list's own checks (hit rate, queue, near misses) and the register total, shown as a range with a confidence and "not a market count"; after search exhaustion it says "Likely reached the end". "Add next 10 best leads" reuses the existing extend contract.
- **Why:** a list showed only "N of target", so nobody knew how big the pool was or when it was used up. Details: docs/project-state/2026-11-09-company-search-result-contract.md.

## 2026-12-09 — Step 4: a list run stops only at the target or the $5 checkpoint
- **Decided by:** Edgars (standing project rule: "company-list runs never interrupt before target or the $5 AI checkpoint"); implemented by Claude.
- **Decision:** standard lists no longer pause at a three-AI-web-search cap or a 45-minute window. Each AI web search reserves a model-aware worst case on the $5 reasoning ledger and settles to its measured token usage plus the search fee, so spend has one checkpoint and is never overrun. Ask-LeadIntel tasks keep their bounded search cap and window. A typed operation limit, Pause, and genuine search exhaustion still end a run. Same-trade companies that subcontract, buy overflow capacity or hire in workforce are judged as buyers unless a supplied exclusion explicitly covers them (generic rule; Ercon's 3 Dec Tier C ruling is the case that showed it).
- **Why:** with OpenAI/Anthropic/Gemini as main researcher every search is an AI web search, so the cap stopped runs after about three queries. Details: docs/project-state/2026-11-09-company-search-result-contract.md.
### 2026-12-16 — First-plan coverage in company lists
The single worker exhausted pending pages before searching again. Concurrent workers counted pending pages as sufficient even when all came from a few searches. In company-list-search-share.test.mjs the old workers used 3 and 4 of 10 searches respectively. For new profile lists with at least one place per initial query, collect the bounded plan first, then prioritize queries with the fewest unique keeps and active claims. Preserve follow-up origins across slices. This trades more early search calls for broader coverage within the same allowance. Controlled results reached 3 per search in both modes. Actual Denmark recall remains unmeasured.

## 9 December 2026 · Step 4 benchmark is scored by script, not by hand

- **Decision:** `scripts/score-step4-benchmark.mjs` scores an exported Companies CSV against a frozen comparator in `docs/benchmarks/` (kept recall overall and by tier, exclusions that leaked through, misses, and companies outside the comparator listed for the manual precision check). It reads the comparator file as-is, so benchmark and code stay in separate PRs (manual §5).
- **Why:** the Ercon → Denmark comparator existed since 3 Dec but no run was ever scored, so "Step 4 works" had no number behind it. A scored baseline is the first acceptance gate for Ercon. Raw recall still needs the run's raw hits, which the export does not include.
## 17 December 2026 — Step 2 Opportunity Radar

Use the existing monitor manager, durable scheduler, versioned findings, Monitoring inbox, personal formats and shared Gmail delivery queue. Existing monitors retain their scope. No automatic enrollment. AI recommendations are optional, reviewed and bounded. A draft preview has no sending authority. See docs/project-state/2026-12-17-opportunity-radar.md for the decision on narrowly scoped future authorization, tests and rollback.

## 17 December 2026 — Radar and the Messages library

Personal email templates remain in the Messages Script Library. Radar stores references, pins approved revisions and keeps the rendered draft in the finding. AI personalization defaults to a reviewed opening. Automatic selection is limited to owner-approved opening text. AI originals always require review.

## 2026-12-21 — [Scout market and publication review](project-state/2026-12-21-scout-23.md)
Use the market for search vocabulary and preserve source spelling. Review leads never authorize contacts or sending. Reuse the existing approved recovery allowance, never buy an extra external search. Isolated overlap with the buyer runner, dossier display, aliases and logs approved by Edgars on the Scout 2.3 branch.

### 2026-12-21 • Scout 2.3 Nordic source handling
Allow tightly scoped first-party formatting variants. Require matching name, role and contact evidence to collapse repeated staff cards. Retain separate-employer gates. Pause blocked publication lookup for 120 seconds per workspace on this worker. For relevant steel and fabrication offers, consult fixed Nordic association indexes within the existing time budget. Cache only public paths for ten minutes. Membership can route a read but cannot establish a buyer relationship. Keep Firecrawl fallback policy unchanged. No schema change. Reverting this follow-up restores the previous gates.

### 2026-12-21 • [Scout 2.4 buyer coverage](project-state/2026-12-21-scout-24.md)
Retain the existing per-company credit authority. Adjust concurrent page reads, stop at three relevant people and spend the largest publication allowance on companies with no matches. Use existing scoped receipts and re-read prior staff URLs. No new table, shared contact cache, permission or paid call type. Treat buying committee functions as hypotheses only. A dated non-financial publication may direct the second public query. Invoice records never seed a name search. Keep the existing employer, billing and external review boundaries. Changes confined to the authorized Scout branch. Revert this commit to disable the new planning and presentation without migrating data.

### 2026-12-21 • [Scout 2.5 evidence and scoring](project-state/2026-12-21-scout-25.md)
Keep the original score and fixed list. Add a parallel diagnostic for likely decision roles and influencers. These never verify purchasing authority. Treat alias and legal heading evidence as page-local. Exact subsidiary headings may isolate a roster. Group brands, unrelated labels and ambiguous names still fail closed. Use a second fixed directory per Nordic market within the same six-second publication deadline. No additional paid routes. Scout-only role recognition in the shared staff reader is limited to the card eligibility condition. Isolated branch alongside #1363, with committee terms also overlapping #1021. No schema, contact, outbound or billing changes. Reverting the commit restores the 2.4 behavior.

## 2026-12-21 · Scout cross-market page ranking (#1378)

Use workspace-only aggregate signals from recent completed Scout directory jobs. Transfer role family, page category and URL layout only. Two distinct supporting domains are required and three misses can demote a route. Existing employer memory is stronger. Keep the same read budget, verification gates and provider controls. For ordinary Norwegian directory repeats reuse an eligible exact successful page for less than five minutes from original extraction. Preserve refresh and recheck paths. See [measurements](project-state/2026-12-21-scout-recovery.md).

## 2026-12-21 · German purchasing departments

Only show shared department addresses separately in the company dossier under Purchasing departments. Require a first-party purchasing page, employer evidence, a current purchasing heading, an adjacent named card and same-domain department mailbox. Keep the published label. Do not assign buying authority, count a department as a buyer, send messages or copy its mailbox into personal fields. [German verification](project-state/2026-12-21-scout-germany.md).

## 2026-12-21 · German external search, navigation and offer ranking

For German buyer directory jobs use independent public indexes alongside the existing web index. A successful lookup can yield no matching links. Keep external records separate from employer-confirmed contacts. Search only with public company terms. The EU TED read-only POST contains a winner name and rolling year filter. No credentials, CRM identifiers, personal contact names or offers are submitted. Fixed industry directory paths may be reused. Employer-specific results remain workspace and CRM scoped with a ten-minute expiry from the original lookup. Recheck publication bodies. Show source status and rank department routes by the seller's offer. No migration. [Results](project-state/2026-12-21-scout-de-sources.md).

## 2026-12-21 · Separate profile evidence from employer-confirmed people

On eligible Scout discovery jobs, skip additional identity checks after a relevant buyer is found. Otherwise use public professional search records and one workspace-authorized Apollo People Search page. No enrichment. Treat profile and directory matches as review leads, even if they agree. Neither masked names nor shared mailboxes count. Keep the existing benchmark definition and paid-service gates. [Comparison](project-state/2026-12-21-scout-intelligence.md).

## 2026-12-22 · Independent professional index

Use scoped, short-lived secondary results after a primary index outage or no qualifying profile. A missing batch means unavailable. An executed empty search means zero matches. Keep website evidence and review leads separate. No contact reveals. [Connector constraints and benchmark](project-state/2026-12-22-scout-secondary.md).

## 2026-12-22 · German committee coverage

On German Scout discovery with operational roles and no original match, review explicit operational and management titles in first-party evidence and one bounded legal notice. Label these as additional contacts. They cannot satisfy the original buyer threshold or feed enrichment, addresses or outreach. A mixed-company page requires an explicit employer heading directly attached to the named card. [Five rounds and rollback](project-state/2026-12-22-scout-committee.md).

## 2026-12-23 · Foreign word library

Owner request: keep an internal library of foreign words and update it each time a missing word causes a mistake. Each such word is a case in `docs/word-library/cases.json` and is run through the real ranking and page-address checks in CI. A measured miss waits as a case until it is checked, added to the product's word table and replayed on the saved pages. General words only, never names or contacts. Words stay in the repository, reviewed and tested, not in a live table: a wrong word spoils every search. [How it works](word-library/README.md).

## 2026-12-23 · One list of search words and page phrases

Partner names, page names, signals and deal terms per language live in `docs/word-library/search-words.json`, keyed by the partner kinds of the Setup step. A word is `draft`, `sourced` or `live`; the product may read only `live` words, and a reader keeps no private list. Local forms come from pages in that language, never from translation. [Word library](word-library/README.md)

## 2026-12-26 · Sites that need the customer's own account: open it and take a file, never log in

Owner decision (card, "file upload" after the free sources): LeadIntel does not log in to another company's site and keeps no login. The terms read on 26 Dec 2026 of Lursoft, Lasso X, DataPeeps and the publisher of Licitationen forbid or reserve automatic collection, also for a paying customer. The Preferred Sources card therefore says what is public, what the account adds, the published price and the rule with the date read, opens the site in a new tab, and takes an Excel or CSV file the customer says they may use. `customer/account-source-card.js` reads the file in the browser and sends only website addresses to the existing `offer_sites` action: unchecked until a list for that country reads them. The facts table there holds only what the sites print themselves; a fact without a source stays out.

## 2026-12-26 · A staff address on the company's second mail domain

Owner decision (card, "Yes, when two cards prove it"): a named work address that a company's own staff page prints on another mail domain than the website's may be approved for a message. Measured on 157 saved Danish company sites: 13 companies print their staff addresses on a second domain and none on the website domain, 100 people; until now such an address was shown and could not be approved. It counts only when two or more people's own cards on the company's site print an address on that one domain and no own card prints one on the website domain. A second domain beside website addresses is a sister company's staff on the same page and stays refused, as do a single card, free mail and shared mailboxes. The server proves this on its own saved copy of the staff page (`backend/src/staff-mail-domain.js`), never on the browser's word, and marks the saved contact for exactly that address; a contact whose address changes loses the mark. Without a saved page young enough the address is refused. Name-pattern guesses still use the website domain.
