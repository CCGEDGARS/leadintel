# LeadIntel Repository Operating Rules

## Shared operating manual (owner-approved 3 December 2026)

Every agent (Claude, Codex, others) reads `docs/policies/agent-operating-manual.md` first, every session. It sets the mission, priorities, working method, quality rules, approval gates and report format. Where it conflicts with an older rule below, the manual wins unless a later dated owner amendment says otherwise. The sections below keep the detailed feature contracts.

## Core message templates are governed

For any AI work involving core outreach templates, factual field preparation, subjects, translation, rewriting or message length/spacing, read `docs/policies/core-template-ai-rules.md`. The approved text in `customer/approved-reference-scripts.js` is the canonical source, not a copywriting suggestion. Preserve every literal outside the declared slots, each style's own sequence and spacing, and its measured body word ceiling. Core AI may prepare designated fields only. Explicit Rewrite is a separate working alternative and cannot redefine the master or first tailored original. Unknown evidence permits only a declared omission/fallback; it never permits guessed facts or a new sentence. Personal templates, AI Original, LinkedIn and translated copies have separate authority. Changes to approved wording or new variable/omission permissions require explicit user approval; do not reinterpret a request to improve personalization as that approval. Verify master preservation, invalid AI responses, save/reload and context-race protection when changing these paths.

## Market intelligence research is governed

For any work involving market research, market intelligence, buying-signal discovery, source selection, source diversification, evidence validation, opportunity scoring, adaptive follow-up research, or the behavior of Market Scan / Market Research / Market Intelligence, use `.agents/skills/leadintel-market-intelligence/SKILL.md`.

Do not claim that a research provider, scraper, enrichment source, LinkedIn access path, or fallback tool was used unless the repository/runtime actually contains and executed that verified path. Preserve the research state model: **Known -> Planned -> Researched -> Verified**.

## Release integrity is mandatory

For any work involving deployment status, production freshness, release links, or whether a fix is actually live, use `.agents/skills/release-integrity/SKILL.md` and the repository release-integrity system.

Never describe a build or URL as latest, current, live, deployed, fixed in production, production ready, or **PROVEN PRODUCTION** unless `release-proof.json` for the exact intended Git SHA and environment has verdict `PROVEN` and all mandatory gates are satisfied.

The required production chain is:

`exact Git SHA -> required CI success for the same SHA -> live release.json same SHA -> backend health -> mandatory smoke checks -> release-proof.json verdict PROVEN`

Never silently substitute an older deployment or old file when the newest intended revision is unproven. An older verified version may only be identified as **LAST KNOWN WORKING**, with the unresolved gate for the newer revision stated explicitly.

Use the fixed release labels defined by the release-integrity skill: **LATEST CODE**, **VERIFIED PREVIEW**, **PROVEN PRODUCTION**, and **LAST KNOWN WORKING**.

## Cooperation and completion rules

If a project rule, saved setting or requested approach appears to conflict with the owner’s goal, raise it as soon as you notice it. Name the rule, explain its likely effect on the result, time or cost, and recommend a concrete alternative. Say what you observed and what still needs checking. Ask for the owner’s decision when the trade-off changes the agreed outcome or requires new spending or permission. Continue independent work and use judgment on routine, reversible choices.

Superseded 3 December 2026: merging to main (= production deploy) needs the owner's explicit OK, via a PR with preview link and benchmark result (manual section 7). After the owner merges, run the normal release and production verification. For the merge procedure itself — approval gates, stacked-branch conflicts, post-merge verification — use `.agents/skills/merge-train/SKILL.md` (owner-approved 5 December 2026).

Mandatory user rule (20 October 2026): finish delegated tasks completely and provide a clear completion confirmation. Carry authorized work through implementation, regression checks, release when required, and verification against the requested acceptance criteria. Do not end with a plan, partial result or defect inventory when the authorized fix remains feasible. Resolve discovered defects within the delegated flow before handing it back. Completion claims must be backed by evidence; a genuine external blocker must be disclosed rather than concealed with a false 100% claim.

The user agreements recorded in `docs/project-state/2026-09-30-leadintel-checkpoint.md` govern continuing work. Own the connected Profile → Companies → Buyers → Triggers → Scripts → CRM workflow. For recurring bugs, record the root cause, inspect related paths, add meaningful regression coverage, and verify save/reload/downstream behavior. Report separately what tests prove, what the exact production release proves, and what authenticated customer evidence proves. Do not substitute a build passing for customer acceptance, ask the customer to repeatedly diagnose basic controls, or claim background work is continuing after the turn. Script generation and approval do not authorize sending outreach.

## Recurring-failure reset and product acceptance

**Project command: “Learn from this case.”** Apply the following steps when the owner uses this phrase, when a previously fixed outcome fails again, or when new evidence contradicts a completion claim. On the next related task, read the latest case entry before choosing a fix. This is an instruction for contributors working in this repository. The executable checklist is `.agents/skills/learn-from-this-case/SKILL.md` (owner-approved 5 December 2026).

1. Identify the exact user action and expected result. Search the relevant project-state note, commits and tests by that action and symptom. Cite the closest previous case and say precisely what its fix and test established.
2. Compare the earlier evidence with the new report or working benchmark. Identify the first point where results diverge, label any suspected cause, and run the cheapest check that distinguishes the explanations. For a reference implementation, compare its inputs, operations, outputs and cost using evidence available for that run.
3. Explain how the earlier test could pass while the user still saw the failure. For an authorized repair, exercise the missed condition through the normal entry point. Preserve a regression test when it can catch a repeat. A retrospective alone authorizes analysis and project notes. Existing permissions govern live research, spending and customer data.
4. Update the existing note for that workflow in `docs/project-state/`. Record the prior case, new evidence, corrected conclusion, regression protection, and any outcome still open with the evidence needed to close it. Link the test or diagnostic without copying private records. Amend the entry when later evidence changes the conclusion. Add a shared instruction only when the lesson applies beyond that case.
5. Tell the owner what changes on the next attempt. Name whether the result was observed with fixtures, on a deployed build, or in the actual customer run. Carry unresolved outcomes forward until the missing observation is obtained.

Owner instruction, 2 November 2026: learning from the repeated Buyers failures must change execution, not only produce another explanation. Use `docs/project-state/2026-11-02-buyers-recovery-contract.md` for the recorded evidence and recovery acceptance criteria. Apply this proportionally to recurring defects and multi-stage product workflows.

- Start with an observable user outcome, the authoritative data owner, and the acceptance evidence needed. Inspect relevant upstream inputs and downstream save/reload/handoff behavior before choosing the implementation boundary.
- When the same journey fails again after a fix, stop the sequence of isolated releases. Reproduce the failure across the real boundaries, inspect state ownership and execution lifecycle, and revisit the hypothesis before another runtime patch.
- Keep observations, controlled reproductions, hypotheses and unavailable evidence distinct. A screenshot's error caption does not establish the complete cause. Record a correction when later evidence disproves an earlier explanation.
- Identify missing authenticated access, traces or production-equivalent test conditions early. Build the integration harness and diagnostics needed to verify the journey; do not transfer basic acceptance testing to the customer through repeated refresh instructions.
- Use failure cases relevant to the change: slow/failed providers, partial progress, refresh/reopen, competing revisions and exact downstream recipient identity. Preserve existing valuable tests; passing test counts and source-marker smoke checks do not establish a real customer outcome.
- Prefer changes that reduce conflicting ownership and duplicated orchestration. Before a structural migration, record data preservation, bounded cost/retries, authorization, compatibility, rollback and measurable acceptance. Reuse working infrastructure; avoid a wholesale rewrite without evidence.
- For background research, acceptance must enter through the actual HTTP wake and `app.scheduled` scheduler wrapper, including task registration, shared invocation limits and saved checkpoints. A test that calls the worker directly cannot prove scheduled continuation or browser-independent execution.
- Report implementation, exact-release deployment, and authenticated product acceptance separately. An outstanding acceptance gate stays open even when the source revision is PROVEN PRODUCTION. Scope any completion claim to the evidence actually obtained.

## Buyers start role contract

For new company selections and durable Buyer research commands, use `docs/project-state/2026-11-10-buyer-start-role-contract.md`. Capture a fresh selected company after its CRM acknowledgement so benign hydration cannot invalidate an ID-less copied owner. Empty saved role arrays are absence: client and server must share the nonempty role selection and preserve the populated Profile committee. Keep manual-role and genuine context/identity guards. A server job that exists must not become a generic missing-roles start error; preserve the actual mismatch and current phase. Prove a fresh qualified selection through real HTTP/SQL, scheduler registration/progress and browser reopen, not only a prefilled retained-buyer fixture.

## Mandatory Buyers research depth and accountability

For Step 5 contact research, follow `docs/policies/buyer-research-depth.md`. For the four visible buyer controls, follow the owner-approved `docs/policies/buyer-contact-button-contract.md`: per-person Recheck does not spend paid contact credits; under the 26 November owner amendment, standalone Find buyers and Refresh buyers stay free and paid contact lookups require separate explicit approval; E-mail and Phone independently request their paid channel, with confirmed data reused. Manual and automatic flows must use the shared adaptive-depth policy in `customer/discovery-engine.js`. Preserve evidence, per-tool execution outcomes and incomplete checks through workspace/CRM save and reload. A configured provider is never evidence that it ran. Paid Apollo and Hunter contact actions retain separate approval gates.

Owner decision, 3 December 2026: Find buyers and Refresh are free and never start a paid lookup. Find email and Find phone are explicit paid clicks for one person and one channel; provider order for both is Apollo first, then Treg only if Apollo finds nothing. Confirmed data is reused, never bought again. This supersedes older text that made Treg the primary email provider.

Owner amendment, 16 November 2026: a named publicly listed company email, including a retained third-party directory listing, counts for manual E-mail/Proceed without paid verification or another source read. Follow the latest listed-email amendment in the button contract. Preserve exact identity/domain/source, explicit rejection holds and stronger existing proof. Label it as an accepted listing with mailbox unverified; message approval and sending remain separate.

User instruction, 21 October 2026: deeper direct-email discovery is mandatory, including original/transliterated names and formats learned from official named colleagues. Complete the three-query Gmail business-contact research plan for every retained full identity. Show source-backed possible matches and name-based patterns separately, explicitly unconfirmed, with actual execution receipts preserved. Gmail candidates never satisfy the confirmed company-email gate. Use policy `20261021-adaptive-depth-v3`; older aggregate completion is insufficient.

## Customer portability is mandatory

LeadIntel is a multi-customer SaaS. Ercon and CCGROUP are test fixtures, never runtime defaults or special-case routing. All research plans, signal candidates, preview themes, company matching, buyer qualification and message context must derive from the active workspace\u2019s seller profile, confirmed offers, selected markets and activated reference models. Reference customers are separate from the seller identity. Do not copy one customer\u2019s industries, sales signals, buyer roles or scripts into another workspace. Unknown context must stay unknown or request input. Add cross-industry and name-invariance regression checks for changes in shared personalization logic. Protect workspace isolation and retain evidence gates.

## Report lifecycle and prevention checks

Apply the recurring-error controls in `docs/project-state/2026-10-01-report-deletion-and-prevention.md`. Authorized fixes require action, not acknowledgement-only responses. For saved artifacts inspect view, save/reload, export/print, individual/bulk deletion, cancellation and empty-state behavior. Deleting snapshots must preserve downstream source evidence and must not be undone by initialization or migration.

## In-app confirmations

Use `LeadIntelDialogs.confirm` for customer confirmations. Never introduce native browser `confirm`, `alert` or `prompt` popups or monkey-patch their synchronous APIs. Await the result before changing data, spending credits, activating automation or sending. Keep Cancel, Escape, focus restoration and context/race guards. Book deletion uses the explicit Delete book action. The runtime regression scan in `customer/test/confirmation-dialog.test.js` protects this standard.

## Step 5 is the current product priority

For Company-search counts, qualification labels, budget messages and continuation, follow `docs/project-state/2026-11-09-company-search-result-contract.md`. Checked manual results, strong fit (80+) and automatic readiness are different states. An unmet target must prioritize its saved unfinished evidence queue before another broad search within the existing request budget. A pass limit must never be reported as measured credit exhaustion. Verify actual queue ordering, budget bounds, mixed scores, partial preservation and saved browser reload; do not fix shortages by weakening evidence gates. The 10 November acquisition amendment requires an explicit strong-fit (80+) goal for normal discovery, saved-evidence reassessment before web requests, gap-specific country/operating queries, small completed fit batches and bounded per-operation usage receipts. Preserve checked/manual results and legacy aggregate accounting without inventing historical receipts.

User instruction, 21 October 2026: Buyers research, qualification, confirmed company emails and usable downstream recipients are the top priority. Use `docs/policies/buyer-quality-supervisor.md`. Test completion and production freshness prove implementation state; they do not prove the requested contacts were obtained. Report research coverage, AI review coverage and usable contact outcomes separately. Never mark the whole step complete while its explicit quality requirements remain unmet.

## Shared research brief is mandatory

User instruction, 22 October 2026: Buyers and Messages must use one source-backed company research brief. Follow `docs/policies/shared-research-brief.md`. Show its compact summary above buyer cards; carry the same verified facts, source quotes, dates, selected-buyer role status, commercial hypotheses and evidence gaps into message personalization and CRM snapshots. Do not substitute an unsupported model summary for evidence or repeat completed research without a meaningful gap/freshness reason. Missing milestone/year fields must not erase other usable buyer context: use the expressly approved bounded factual opening variation. Preserve canonical masters and all saved/manual work; explicit replacement retains Undo. Verify the actual Buyers → Messages → CRM → reopen flow and cross-company isolation.

## Multilingual research and outreach

For language selection, Russian/Kazakh outreach, Kazakhstan research, translation or language persistence, use `.agents/skills/leadintel-multilingual-outreach/SKILL.md`. Preserve the protected core-template and release-integrity rules.

## Ask LeadIntel is advisory only

Owner amendment, 18 November 2026: Ask LeadIntel may prepare and run explicitly reviewed research tasks using a selected saved Flow: ranked company lists, optional buyer/contact research, and user-triggered CRM save/export. Clarify material ambiguity, missing references, geography mismatches, output format and paid contact permission before dependent work. A dedicated Run control authorizes the displayed frozen task and bounded research allowance; saved provider/channel permissions and spending limits still apply. Blocking failures and missing funds are red with an explanation and recovery action. Preserve checkpoints, receipts and exact evidence; stop dependent work, never silently skip a required verification or mark a shortfall complete. Sending, settings changes, code changes and template changes remain outside this authority. This supersedes advisory-only restrictions solely for these reviewed task controls.

User instruction, 27 October 2026: Ask LeadIntel explains every journey step, diagnoses missing information and connections, checks quality, creates drafts and recommends solutions as a business mentor. It must never change code, interface elements, settings, workflows, processes, CRM records, approved templates or operational data, even when requested in chat. It must never send, approve, activate or execute. Use dedicated app controls for operational changes; chat history, memories and explicitly managed skills remain separate. Public website reads and research are permitted; retain actual execution receipts, sources, access gaps and uncertainty. Do not advertise book-created skills or paid contact enrichment inside Ask LeadIntel until those capabilities are genuinely connected and verified.

Owner amendment, 10 November 2026: Ask LeadIntel may run saved public research jobs using configured Firecrawl extraction/search and permitted Apollo identity-only discovery. Use `docs/project-state/2026-11-10-copilot-public-research-plan.md`. Retain the target across follow-ups, read discovered sources, execute shared public contact/Gmail query plans, preserve receipt-backed partial progress and restore chat research after reopening. No paid contact reveals/verification, mailbox access, CRM writes or operational changes. A published contact and a completed search remain distinct from deliverability/identity confirmation. Prove the actual authenticated HTTP → registered scheduler → fresh browser journey and exact-SHA release separately.

## Book-derived workspace skills

User-approved 27 October 2026: Content Library → Books and Skills. Up to three source books and thirty independent saved skills per workspace; zero to three relevant skills per answer. Turn to skill requires completed book analysis and confirmation. Skills must cover all readable source sections, retain honest coverage, survive book deletion and export as self-contained SKILL.md/reference packages. Never retrain or claim retraining of the underlying model. Workspace isolation, owner-only management, quota accounting, revision/lease guards, explicit deletion and protected master/advisory boundaries apply. Temporary source text is removed after successful generation. Skills used must come from validated supplied skill IDs, not model-invented attribution.

## Working speed and verification cadence

Owner instruction, 30 November 2026: keep quality, cut waiting time and research spend. These rules set how often expensive checks run. They do not weaken the acceptance, release-integrity or evidence rules above.

1. **Batch fixes.** Group related fixes (target 3–5 per batch). Each PR still needs CI and the test-baseline check before merge, but not its own full live run.
2. **Fast check between PRs.** Run the pipeline on a fixed 3–5 company subset of the reference benchmark. Keep the subset unchanged so results stay comparable. A subset pass is a regression signal, not customer acceptance.
3. **One full live run per batch.** Run the full benchmark once at the end of each batch, and before any acceptance or completion claim. Log duration and Firecrawl credits every time.
4. **Test baseline.** Keep the known failing test IDs (469 on 30 November 2026) in a committed baseline file, with a script that fails only on new failures and reports newly passing ones. Use it instead of manual failure diffs. Until it exists, building it is the first task of the next batch.
5. **Run test suites sequentially, never in parallel.** Parallel runs have corrupted captured results.
6. **Stay skeptical.** A sudden large change in failure count, credits, run time or benchmark score is verified before acting on it.
7. **Run budget.** If one full run exceeds 250 Firecrawl credits or 45 minutes, stop and find out why before continuing.
8. **Batch report.** After each batch, report to the owner in at most 5 lines: fixes merged, benchmark score before → after, run time, credits used, next batch plan.
9. **Backlog.** After the current Step 2 company scan / buyer-finding work, reduce the baseline failures: delete obsolete tests, fix real ones.

## Mandatory Step 2 contact research quality

Read the official staff directory before ranking. Keep every distinct published person and role with its source, including first-name-only staff, and show that roster count separately. Owner amendment, 2 December 2026: list up to ten relevant managers with their contact details, and give each listed staff member a Research action. A surname found only on contact-data sites is shown as probable with its sources. A company-pattern e-mail is used only after a passing mailbox check and a rejected made-up address, and is labelled as such. See `docs/project-state/2026-11-30-website-decision-makers.md`. A parent-company contact, a former officer and a person with uncertain employment must retain those distinctions. Never infer a surname or direct contact detail. For changes to discovery, ranking or persistence, verify the saved EXACO reference by name and role through the Step 2 job and reload. The captured official page has eleven people. Report controlled replay and live outcomes separately.
