# Company-search results and continuation contract

Owner report: the Companies page displayed 25 identified companies, nine websites checked, two "qualified" cards (81 and 69), and 22 awaiting review after a request for five. The page called a three-pass stop an exhausted research budget.

Confirmed causes reproduced against the real browser runner:

- The manual evidence-check result `eligible` was displayed as "qualified", although it intentionally retains checked companies at every fit score. Automatic readiness uses separate evidence gates and an 80-point minimum.
- Automatic broadening reopened general searches before the saved evidence-review queue. A controlled test with a known unfinished domain confirmed the first paid query was a new market search.
- The UI used `autonomousDiscovery.exhausted` to claim the call budget was spent. That flag also covered the independent search-pass limit.

The exact private run's provider receipts were unavailable: automatic approval review rejected detailed workspace export through the remote browser. Nine checks, three passes and a shortfall do not establish a particular failed provider, actual credit use, or a Denmark-wide lack of prospects. A US page in the screenshot does not by itself prove that all saved country-attribution evidence is invalid. Preserve the existing target-market evidence gate; do not repair the count by relaxing it or inventing a purchasing need.

Required behavior:

1. Keep checked companies, strong fit (80+), automatic readiness, purchasing application and confirmed buying intent separate. A manual result below 80 remains available and is visibly marked for manual review.
2. If the checked-company target is unmet, process saved unfinished companies before purchasing new broad discovery. Reuse the original request budget and scope/cancellation guards. Attempt each queued domain at most once per automatic request. Use the existing scoped review queue's persisted attempt order so later requests give untouched companies their turn before retrying stalled checks; do not introduce a competing queue owner.
3. Preserve successful queued checks through subsequent searches, partial batches, save/reload and downstream selection. Never overwrite saved buyers or CRM data merely to improve the list.
4. Report measured call exhaustion, insufficient allowance for another bounded check, pass limit, provider failure, cancellation and a reached target separately. A stopped shortfall is not a full-success progress bar. Do not imply that a target guarantees sufficient qualified prospects.
5. Guard the contract with executable tests: queue-before-market ordering, shared call cap, queued success without another market wave, mixed 81/69 score rendering, genuine versus false exhaustion, and authenticated persisted browser reload. Source-marker checks alone do not prove this contract.

Acceptance must record code checks, exact-release proof and authenticated UI evidence separately. Use controlled provider fixtures for regression work. Do not spend another paid research run solely to repeat deterministic tests or export private workspace detail to prove a label change.


## 16 December 2026 — Optional events in Step 4

For core and lookalike lists with signals off or boosted, allow one metered review of the existing pages when a missing dated event alone explains a gap or low profile grade. Persist the retry on the task. Keep the original reason in the review log and require the new review to clear all ordinary gates. A required signal, trigger-led or opportunity-led search does not use this correction. No migration or retroactive change to completed lists.

## 10 November acquisition amendment

See `2026-11-10-company-research-yield-audit.md`. Normal discovery now explicitly targets strong-fit (80+) companies; lower-score checked results still remain available for manual selection. Deliberate saved-target rechecks and campaign checks retain their checked-company completion semantics. Keep the goal and its actual count in the page and journey model consistent. Use fresh saved operating evidence before another web request, country/operations queries for static gaps, small complete acquisition/fit batches and a request-scoped deduplicated operation ledger. Earlier runs without receipts display aggregate totals only. Whole-request spending must be compared with whole-request counters, never the last-pass website count.

## 2 December · Company-fit model response boundary

The retained previous dashboard could take a sourced 85/100 assessment labelled `Competitor` and store it as a buyer. Uppercase or padded `Insufficient` evidence could instead trigger provider retries even though the provider answered. The original November classification PR did not reach main; its fixture assertions for old score grouping do not describe the current screen.

Normalize stated relationship and evidence status before interpreting fit or exact first-party evidence. A stated unknown relationship fails validation rather than falling back to buyer. A genuinely omitted relationship keeps the established compatibility fallback. Comparable identifier formats can only select supplied offers, sources and quote choices. Preserve project checks, questions, evidence provenance, current score ordering, old saved records and manual/automatic qualification boundaries. This does not reclassify historical rows whose raw model answer was never retained, change the newer background list algorithm or alter research budgets.

Regression: `customer/test/company-fit-classification.test.js` covers the model response, saved round trip, score ordering, and evidence-review outcome without retry. A bounded post-change provider benchmark and authenticated customer shortlist acceptance remain separate from fixture and release proof.

## 3 December · Whole-run caps on standalone lists (audit finding 4)

Owner delegated the repair (18:09). Confirmed in code: a blank budget set `runToTarget`, which disabled the operation allowance that `configuration()` had already defaulted (40 an asked company); the AI web-search cap, the 20-check no-yield pause and the reasoning spend ledger were enforced only for Ask tasks (`criteria.taskId`); and a resume after an allowance, spend or search-budget stop silently re-armed `runToTarget`.

Change: a blank budget keeps the recommended default allowance; the grounded-search cap, no-yield pause and $1 reasoning ledger apply to every path; one run works inside one 45-minute window (`time_budget`, matches the 30 Nov cadence rule); an allowance stop resumes only with an explicitly added 10–5,000 operations (UI shows and confirms the exact number); the $1 and +3-searches approvals now appear for standalone lists too; every explicit resume grants a fresh no-yield window. Legacy saved lists that already carry `runToTarget` keep their allowance behaviour but gain the time window and yield pause.

Superseded test updated: "a legacy spend-paused list resumes without another dollar approval" now asserts the explicit approval (`backend/test/company-list-token-receipts.test.mjs`). New regression: `backend/test/company-list-caps.test.mjs` (default allowance; refused plain resume after an allowance stop with matches kept; approved top-up completes; 45-minute window stop and fresh-window resume). Fixture evidence only; live yield and cost are measured by the Ercon → Norway benchmark run.

## 3 December · Live Ercon → Denmark run: Pause lost the revision race; stopped only by disconnecting a provider

Owner baseline run (20:23–20:46, Ercon workspace, Denmark, target 10, blank budget → `runToTarget` on the deployed version): **1,302 operations, 318 sources assessed, ~$10.85 estimated AI reasoning plus provider charges, 0 of 10 matched, 323 incomplete/rejected source checks.** Pause failed every time with "The list progressed in another session. Refresh and try again." (screenshot, 20:37): the runner checkpoints every operation and each checkpoint bumps `revision` (`company-list-research.js` checkpoint UPDATE), so a revision-matched pause can never land on a hot run. The owner stopped the spend only by disconnecting the OpenAI key (auth failures stop immediately).

Repair (`step4/pause-kill-switch`, stacked on the whole-run caps): pause skips the revision gate — stopping is idempotent and loses nothing — flips a queued/running list to `canceled` with the lease cleared, and succeeds as a no-op on an already-stopped list. Delete, resume, extend and save keep the strict revision check. Regression: `backend/test/company-list-caps.test.mjs` pauses a hot run with a stale revision through the real route and rejects the runner's late work.

Open (needs the owner's export to diagnose): why all 323 checks failed — found-but-rejected (evidence/size gates) vs never-found (query quality). The saved list's receipts and the rejection reasons decide; no fix before that evidence.

## 3 December (21:10) · Owner ruling: employee counts and turnover are reference, never a rule

A company whose other criteria match is kept when a figure is missing, unpublished or outside the stated preference; the note stays on the result as reference. Already true in the register layer (TargetCriteria reports sizes, never excludes). Now enforced at the review gate too: a size-only review gap no longer holds or rejects a company (`sizeReferenceReview` in `customer/company-lists.js`), and the shared prompt instruction says so outright. Mixed gaps keep their non-size parts and still hold the company. Codex's #1054 ranks by these preferences; this ruling settles the enforcement side and #1054 remains the ranking follow-up after rebase.

## 4 December 2026 · The second size gate: register verification parked fitting companies

Live run, 11:49: the rebuilt Denmark list (target 10, allowance 400 operations) paused at 26 operations / $0.58 with "Research paused before the next AI call would exceed the estimated reasoning budget." `spendLedger` initialized every run's reasoning limit to a flat $1 — sized for Ask-LeadIntel task budgets, not standard list runs — so a standard run would have needed ~ten $1 approvals. Correction: the default ceiling scales with the operations allowance ($1 per 40 operations, minimum $1; 400 ops → $10, in line with the 3 Dec baseline's real cost), and the $1 resume approval re-bases a list stuck under the old flat ceiling to the scaled one. The visible pause-at-ceiling guard and the explicit approval contract stay. Regression: company-list-token-receipts (scaled-ceiling test plus the end-to-end spend-paused resume at allowance 400). Live observation still open: the resumed/ re-run Denmark list completing within the scaled ceiling.
## 4 December 2026 · The second size gate: register verification parked fitting companies

Live Denmark run, 12:31: eight fitting Danish steel/industrial-service companies (MT Stålindustri, Danish Steel Manufacturing, Skanda, JKL Stålteknik, Limfjordens Smede & Montage, Lolks Industrial Services, 3W Industri Service) sat in "Incomplete or rejected source checks" on "Headcount · Needs verification · Turnover · Needs verification" while the list showed 0 of 10. Prior case: the 3 December size ruling, applied then only to the review-gap path (sizes-are-reference). New evidence: `checkProjectFacts` holds a second gate — a candidate with mandatory-flagged size rules of status unknown was parked as needs_evidence after one register search + lookup found no figures. How the earlier test passed while the user saw the failure: the 3 Dec regression exercised review gaps, not the project-fact register gate. Corrected conclusion: the ruling binds every gate; unverifiable headcount/turnover now annotate the candidate (`sizeReference`) and it proceeds to evidence review; an evidence-backed mismatch on a mandatory size rule still fails, and other mandatory facts (ownership) still require evidence. Regression: company-list-target-criteria "unverifiable headcount and turnover never park a candidate", through authenticated HTTP start and the registered scheduler, failing-before confirmed on the pre-fix runner. Open: the resumed live Denmark list accepting the parked companies — live observation pending.

## Case: every reasoning stage ran on the workspace's flagship model (owner cost decision, 4 Dec 2026)
The live Ercon Denmark run priced every call — query planning, page extraction, final review — at the
selected model's rate, ~$0.012 per operation with a 50× spread between the provider's tiers. The owner
chose: bulk stages (plan, assess) run on the connected provider's small tier (gpt-6-luna,
claude-haiku-5-5, gemini-3.8-flash); the final evidence review keeps the workspace-selected model; a
bulk answer that does not parse escalates once to the selected model inside the same operation, with
both attempts on the ledger and the receipt (`routing: bulk` / `routing: escalated`, plus
`bulkInput`/`bulkOutput` for the paid first attempt). An already-cheap selection is never rerouted.
Contract tests: company-list-token-receipts ("bulk stages route…", plus the per-model sums in the two
provider-path tests). Validation rule: the fixed benchmark subset must return the same matches, or the
routing change does not ship.

## Case: the $0.58 pause read as an error (owner decision, 4 Dec 2026: $1 checkpoint + $5 steps)
The live run's first spend pause ("Approve $1 more and resume") looked like a failure. Decision: the
first $1 ceiling stays, reframed as a deliberate early cost preview — the pause copy now opens with
"Normal cost checkpoint, not an error" — and each approval adds $5 (`resumeReasoningStep`), so a run is
interrupted once, not every dollar. The resume contract takes `additionalReasoningUsd: 5`; the old `1`
is refused so a stale page cannot under-approve. This supersedes the allowance-scaled default ceiling
(same day): with bulk stages routed to the small tier, $1 covers most of a standard run's research, and
the early checkpoint is wanted. Contract tests: company-list-token-receipts ("every list pauses once at
the $1 checkpoint…", "a spend-paused list resumes only after the explicit $5 approval…").

## Case: a fresh list re-paid for what earlier lists had learned (owner cost decision, 4 Dec 2026)
The live Denmark run re-read ~10 directory pages that an earlier list had already found fruitless, and
a repeat run would re-search for companies earlier lists had already matched. Reuse before search: at
start, `priorListKnowledge` seeds the new list with earlier lists' matches from a shared market (up to
30, queued first and verified afresh — found without search operations) and records list pages whose
`listed_companies` review queued 0 companies; `queueHits` never queues those domains again and notes
the skip once per domain (`reused_list_page`, resolved, so it informs without cluttering incomplete
checks). Only this workspace's own lists are mined; another market's matches are not assumed to fit.
A `knowledge_reuse` receipt opens the list's record. Contract tests: company-list-reuse (both
failing-before proven: 0/2 without the implementation, 2/2 with it).

## Amendment, 4 Dec 2026 evening (2): the yield guard no longer pauses
The yield pause ("Resume to continue with the saved criteria and matches.", after 20 assessments
without a new match) read as an error just like the $1 checkpoint did — the owner asked twice in one
run. Owner decision: a run pauses only at the money checkpoint; it otherwise continues until the
target is reached, the operations allowance ends, or the run window closes. The runner no longer
throws `research_yield` (the progress baseline is kept in state); legacy lists already paused under
the old guard still resume through the existing resume path and UI branch. Contract test: "the run
pauses only at the money checkpoint…" in company-list-token-receipts.

## Amendment, 4 Dec 2026 evening (3): a blank limit runs to the target
The allowance pause interrupted the owner again at 400/400 operations with 4 of 10 found ("normally i
dont want to be interrupted unless we reach 5 usd or finish"). Decision: with a blank operation limit,
`criteria.runToTarget` is set at start — the run continues until the target, the $5 reasoning
checkpoint, the 45-minute window, or genuine search exhaustion; the allowance stays visible as a
gauge. An explicit limit typed into the form remains a real cap with the explicit-approval resume
(audit finding 4 narrows to that case). A blank-limit list paused under the old rule switches to
run-to-target on its next resume. This also honors the form's own promise: "Leave blank to continue
while the search finds useful leads." Contract tests: company-list-caps ("a blank budget runs to the
target…", "a blank-limit list paused under the old allowance rule resumes…").

## Case: Step 4 content review (owner request, 4 Dec 2026 evening)
Three content errors found and fixed. (1) The allowance pause said "The search paused: X of Y…"
without its cause — the deliberate 25 Nov plain-words fix overshot, and the owner asked twice in one
evening whether a pause was an error; it now opens "Your operation limit is used:" — still the
customer's words, and since the run-to-target amendment this pause only exists for limits the
customer typed. (2) "The bounded search plan finished below target" misdescribed run-to-target lists;
now "The search ran out of useful new queries below the target." (3) The blank-limit form line now
states the one cost fact worth knowing upfront: "AI reasoning asks for your OK at each $5."
Contract: company-list-paused-words.test.js (amended with the supersession note).

## Restored case entries (lost to merge-conflict resolution between #1178–#1181, same day)

### Old drafts and legacy search results — reuse the knowledge, remove the spam (owner decision, 4 Dec 2026)
Saved search copies (`kind: search_snapshot`) feed `priorListKnowledge`: a legacy company is seeded
when its market tag fits or names none, evidence checks decide. A dead start (0 results, 0
operations, not running, never saved, no CRM link, no task) is auto-removed 3 minutes after its last
touch — "remove spam in 3 minutes … unless there is useful info for next research" — so drafts with
matches or spent operations are never auto-removed. Default-named drafts display as
"<markets> · target N · <date>". Contract tests: company-list-reuse.

### The owner's OpenAI credits ran out (4 Dec 2026) — funds pause proven; any provider can drive
Through real boundaries (workspace key, provider HTTP, app.scheduled): the first 402 with OpenAI's
insufficient_quota body pauses the run at once (`failureCode: funds`, billing copy), and a plain
resume after credits return completes it (company-list-provider-funds.test.mjs). Anthropic and
Gemini each drive a full Step 4 run with bulk stages on their small tier and per-model usage counted
(company-list-any-provider.test.mjs); Settings already offers all three with "Use X instead". The
resume button for funds/connection pauses reads "Resume research" (restored here after the merge
dropped it).

## Case: remaining-steps audit — bounded research tasks routed, delivery copy humanised (5 Dec 2026)
Morning sweep of the remaining steps (Profile, Strategy/Market research, Triggers/Monitoring, CRM,
Delivery) under the owner's standing instruction. Cost: the `/api/ai/generate` bounded research tasks
(`company-extraction`, `buyer-fit` — Steps 1–3 triage, high-frequency) ran on the flagship; they now
route through `bulkTierModel` to the provider's small tier, proven behaviorally (request body model
asserted). Writing, translation and profile synthesis keep the selected model deliberately. Healthy:
search routing (primary→specialist with receipts), research verification on the selected model,
monitoring and CRM engines contain no direct AI calls, delivery has none and its idempotency chain
(request hash → reservation receipt → replay match → content-revision assertion) is sound. Delivery
UX: the interruption message told customers to "reconcile mailbox and queue receipts" — both sides
now say what actually happens: "Review interrupted delivery" checks the mailbox and queue first, so
nothing is sent twice. Contract tests: ai-company-extraction-route ("bounded research tasks run on
the provider small tier…", 8/8), email-campaigns 39/39.

## Case: CVR register-first discovery built; outcome guarantees for routed stages (5 Dec 2026)
Owner: "working on cost make sure the outcome is not impacted significantly … fix cvr".
(1) Outcome guarantees: scan extraction and the company brief now retry once on the selected model
when a small-tier answer is unusable or empty — routing can never cost a result (contract tests in
bulk-tier-routing). (2) Gemini connection checks surface Google's own reason (api_key_invalid with
where to create a key, api_disabled, quota, model) instead of "400 · INVALID_ARGUMENT" — the owner's
live Test & save failure, now 5/5 in ai-connection-check-cause. (3) Register-first discovery: after
the first search plan, a Danish list asks datacvr.virk.dk's gateway for active companies matching the
plan's first query — rows with a website join the normal pipeline (evidence checks decide), the rest
become exact-name queries, everything capped at 15+15, one `register_discovery` receipt. The gateway
contract is assumed from the public search UI and is NOT verifiable from the development environment
(egress blocked): the parser is tolerant, anything unexpected degrades to `unavailable` and the run
proceeds exactly as before — never wrong data. LIVE GATE OPEN: the first production Danish run's
`register_discovery` receipt shows whether the contract matches; if it reads `unavailable`, the
fallback worked and the request body needs adjusting against the real gateway.

## Case: whole-app security review (5 Dec 2026) — isolation clean, link sinks hardened, ratchets added
Fresh-angle review under the owner's instruction. (1) Multi-tenant isolation: full scan of SQL against
the 125 workspace-scoped tables; every unscoped statement (61 file::table pairs) resolves to a
reviewed safe idiom — claim-then-id lease runners, server-generated ids, signed webhooks. Verdict
clean; scripts/scan-workspace-scope.mjs + workspace-scope-ratchet test fail on any NEW unscoped
statement. (2) XSS/link injection: esc() escapes quotes, so attribute breakout is closed; of 24+
string-built href sinks, one unescaped internal URL was wrapped (workspace-storage-management) and an
app-wide capture-phase click guard now refuses javascript:/vbscript:/data: URLs, making any future
validation miss harmless; rendered-link-safety test freezes both invariants. (3) Silent-swallow
provider failures: architecture present platform-wide (credit-health recording, payment alerts,
Step 5 two-strike pause); no second grind-class hole found.

## Case, 5 December 2026: hidden parsed rules read as bugs — every list now echoes what it understood

Prior case: 3 December, a correct "too large" parking from a size limit the engine had read out of the
brief text looked like an error; the owner also read a register-verification wait as a stall. Root
cause was communication, not logic: `projectFactRules` (discovery-engine) silently turns brief and
questionnaire text into hard rules, and nothing in the product showed which rules were read. Owner
approved the fix 5 Dec ("take it over and improve this communication gap").

Fix (PR #1193): pure `understoodCriteria()` in the shared model renders each parsed rule in the
customer's words with its effect — required (set aside, no-figure waits for register verification),
preferred (never excludes), excluded, or report-only — or says plainly that no limits were read.
Rendered at the preview (before any spend) and in the saved list's criteria details. Legacy lists
without a parsed profile show nothing rather than a false reassurance. Read-only; no research-path,
provider or cost change. Regression: customer/test/criteria-echo.test.js drives the real text→rule
extraction and asserts both render sites.

## Owner request, 6 Dec 2026: the lead pool estimate and "Add next 10 best leads"

Owner: "maybe somewhere on the top we have to disclose the approximate number of potential leads measured by score
match? and then user press the button and get best scored leads added?" Before this, a list showed only "N of target"
and, once complete, a collapsed "Adjust" form; nothing said how big the pool might be or when it was used up.

Change (client only, no research-path or cost change): pure `leadPool()` in `customer/company-lists.js` estimates the
pool from the list's own measurements — matches found (and strong fit 80+), companies checked (matches plus named
rejected/needs-evidence checks), a smoothed hit rate, sources still queued, near misses, and the DK-CVR register total
when present. It renders directly under the list heading as a range with a stated confidence and "not a market
count". Under 10 companies checked it gives no range; with nothing queued and no register total it is open-ended
("12+"); after `search_exhausted` it says "Likely reached the end". A complete or exhausted list gets one button,
"Add next 10 best leads" (exhausted: "Search again for 10 more"), which uses the existing `extend` contract
(runToTarget, $5 checkpoint unchanged). Leads from the latest addition carry a "New" badge where their score ranks
them. An exhausted list no longer shows a Resume button that would stop again at once. Regression:
`customer/test/company-list-lead-pool.test.js`. Open: the estimate's accuracy is unmeasured until a live Denmark run.
Review fixes (Codex on #1203): assessment-stage gaps now save the assessed company and `stage: assessment`, so they count
as checked non-matches (not directory pages, not close calls); a list stopped at its target with nothing queued and no
register total stays open-ended even with near misses. Lists saved before this change lack the stage field.

## Amendment, 9 Dec 2026: no search-count or time pause; same-trade capacity buyers count
Prior cases: 3 Dec whole-run caps (grounded-search cap and 45-minute window applied to every path), 4 Dec
amendments (2) and (3) that removed the yield and allowance pauses. Audit against the standing rule
"never interrupt until the target or the $5 checkpoint" found two pauses left: `search_budget` after three
AI web searches and `time_budget` after 45 minutes. How the earlier tests passed while the rule was still
broken: every list test injects `services.search`, so the grounded path and its cap never ran in a list
test, and the window test asserted the pause as wanted behavior. Change: standard lists charge each AI web
search to the $5 ledger — the only spend stop. Before the call it reserves a worst case per answering
model (main + fallback: 30k in, 15k out, $0.035 fee); after it, each attempt settles to measured usage, and an
attempt with no usage keeps its worst case (Codex review on #1211: a flat $0.05 undercounted expensive models); the cap and window remain for Ask-LeadIntel tasks; a legacy
`search_budget` pause resumes without an approval and the UI shows "Resume research". The assessment and
review prompts (profile and legacy paths) now state that a same-trade company that subcontracts, buys
overflow capacity or hires in workforce is a commercially relevant buyer, rejected only by an explicit
supplied exclusion confirmed by its own sources. Regression: company-list-stop-rules (3 tests, failing
before), company-list-caps amended. OPEN: whether the Ercon workspace's saved profile exclusions name
fabricators as competitors (workspace data, not code); and a live Denmark run showing Tier C companies
(CPH Steel, Rala Steel, JT Stål, JKL Stålteknik) kept.

### 17 Dec 2026 · Denmark specialist coverage
The search-share fixture established fair allocation among supplied queries. The December 14 saved list still had 1/7 steel-building contractors and 0/3 workshops, plus one benchmark exclusion. On 75ef14d9 a construction-first eleven-division fixture used mining and basic metals in slots three and four. Replace the tail for eligible Danish profiles and deduplicate the planner output. See company-list-specialist-search.test.mjs and company-list-search-share.test.mjs (HTTP start, scheduler, persisted plan, no evidence means no match). A separate public search surfaced two previously absent target domains within the first ten hits per query. It did not establish LeadIntel qualification. Open: check the actual frozen profile, archive the next authorized execution and scorer output including exclusions, unread sources and cost. No historic lists rewritten.
