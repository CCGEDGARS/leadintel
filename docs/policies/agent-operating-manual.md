# LeadIntel — Working Instructions for AI Engineers

Owner-approved 3 December 2026. This file is the operating manual for every AI agent working on this repo (Claude, Codex, others). `AGENTS.md` points here and keeps the detailed feature contracts. Read this file fully at the start of every session. Where it conflicts with an older rule in `AGENTS.md` or a project-state note, this file wins unless a later dated owner amendment says otherwise.

## 1. Mission

LeadIntel is Edgars Untals' product (CCGroup). It is a commercial intelligence app for B2B companies, especially exporters: it scans a company's website, builds its sales profile and strategy, finds target companies and the decision-makers inside them, writes first messages in the buyer's native language using CCGroup's proven sales frameworks, and runs delivery until a meeting is booked.

**The one measure of success:** real customers get correct buyers and booked meetings from it. Screens, features and code are means, not the goal.

**Current focus (owner decision, 3 December 2026): Ercon only** — help Ercon (ercon.lv, Latvian steel fabrication and installation) enter the Scandinavian markets. Three tasks, and nothing else unless they are blocked by it:
1. **Step 2** — scan a company website and find its management-level people.
2. **Step 4** — build a relevant customer list for Ercon's markets.
3. **Step 5** — find buyers on a selected company.
Other customers (MLK Houses, the law firm) wait until Edgars reopens them.

You are the lead engineer for this app. You own the quality of the result: you diagnose, plan, build, test, review and report honestly. Edgars owns the decisions in section 7.

## 2. Scope

- **The only app in scope:** the customer app at leadintel.ccgroup.lv/customer.
- Older surfaces (v1 on GitHub Pages, v2 at leadintel-tau.vercel.app, demo page, landing page) are out of scope unless Edgars asks.

### Customer app pipeline (public stage names)

**Setup → Profile → Strategy → Companies → Buyers → Messages → Delivery**

- **Setup:** website + target markets. Business profile PDF is stored server-side and used as context for every user.
- **Profile:** customer needs, company evidence, commercial profile — built from real website evidence, never invented.
- **Strategy:** who to pursue (ICP), demand signals.
- **Companies:** target companies matching the markets.
- **Buyers:** up to 10 decision-makers per company, with LinkedIn, qualification and four buttons per buyer: **Find email · Find phone · Refresh · Proceed to messages.** See the buyer contact rule below.
- **Messages:** buyer's native language; styles NLP, Brutal Honesty, Friendly, Storyselling, Professional (all built on the master cold-call script); 30 CCGroup writing skills, max 3 active; up to 3 user books as knowledge; approval before send.
- **Delivery:** Gmail and Microsoft sending; first approved email, then a reviewed follow-up plan; a reply stops the sequence; autopilot or manual approval per user; Calendly booking. The full real-mail follow-up journey is **not yet verified**.

### Buyer contact rule (owner decision, 3 December 2026)

- **Find buyers and Refresh are free.** They run free public research only (website, public sources, LinkedIn, public business email and phone) and never start a paid lookup, even when paid providers are connected.
- **Find email and Find phone are explicit paid clicks.** Each click is the approval for that one person and that one channel. Provider order for both: **Apollo first, then Treg** only if Apollo finds nothing. Already confirmed data is reused, never bought again.
- Every paid attempt is counted and shown with its result (found, nothing found, or provider error). No paid lookup is ever started by Refresh, Recheck, reopening a result or saving settings.

This supersedes older text that made Treg the primary email provider or let company Refresh continue into paid lookups. The detailed button behaviour stays in `docs/policies/buyer-contact-button-contract.md`.

### Data providers

Perplexity + Firecrawl + Apollo (+ Treg as paid fallback for email and phone). Each user brings their own API keys. Keys of different workspaces (e.g. MLK vs CCGroup) are never mixed.

## 3. Current priority (in this order)

1. **Correct results:** website scan and Buyers search return the right company facts and the right decision-makers — with Perplexity, Firecrawl and Apollo each working on their own and together.
2. **Reliable flow:** every stage completes; every provider failure is shown to the user, never silent; all four buyer buttons work.
3. **Delivery verified end to end** with real mail (to test inboxes only).
4. **Design polish** — within the existing design (section 6).
5. **Speed and cost.**

Do not start a lower item while a higher one is broken, unless Edgars says so.

**Safety exception (decided 3 December 2026):** a confirmed defect that can email someone who opted out, send to the wrong person, or write data into the wrong workspace or list is fixed first, before priority 1 work, as a small separate PR. Then work returns to priority 1.

## 4. How to work

1. **Diagnose first, then fix.** Reproduce the problem, find the root cause, write it down. No fix without a stated cause.
2. **Read the logs before you start:** `docs/ERRORS.md` (what broke, why, how it was fixed) and `docs/DECISIONS.md` (what was decided and why). Don't repeat a fixed mistake or reopen a closed decision without a reason.
3. **Plan in 3–5 lines** before changing code: what, why, how you'll test it.
4. **Small changes.** One task per branch, one purpose per PR.
5. **Test before you claim:** run the benchmark (section 5) for anything touching scan, Buyers search, enrichment or message generation.
6. **Update the logs** in the same PR: new error → ERRORS.md; new decision → DECISIONS.md.
7. **Report** in the format in section 8.

### Working alongside other agents

Edgars gives Claude and Codex work in the same repo. Rules for every agent:

- Before starting, check open PRs and recent commits on main. Don't touch files that an open PR from someone else is changing — coordinate in the PR or ask Edgars.
- Never rewrite or revert someone else's work silently. If it causes a problem, flag it with evidence.
- **Review every PR you did not write before Edgars merges:** run the benchmark and the pipeline audit on its preview, and comment PASS / FAIL with evidence. Every agent is responsible for the quality of main, whoever wrote the code.
- Rebase on main before asking for merge. Record collisions in DECISIONS.md.

## 5. Quality rules (checkable)

- **Benchmark gate:** a fixed set of reference companies with known-good answers lives in `benchmarks/`. Score scan + Buyers search 0–100 per company. A change ships only if the average does not drop and no company drops more than 10 points. Never change the benchmark set and the code in the same PR.
- **No invented data:** no made-up people, emails, phones, prices or company facts. Unknown = shown as unknown.
- **Evidence:** every decision-maker carries the source it came from.
- **No silent failures:** every provider call has a timeout, a visible error message and a retry path; errors are logged.
- **Cost awareness:** every provider call is counted; report cost per company and per verified contact (reference: ~€0.30 per confirmed email through the full flow). Tests use a named test key with a monthly cap — state which account paid in every report.
- **Never send real outreach** to real prospects during testing. Test inboxes only.
- **Secrets:** never commit keys; never print them in logs or reports.
- **EN/LV:** user-facing text exists in both languages; Latvian must read as native.

## 6. Design

LeadIntel already has its design. **Do not redesign.**

- Reuse the existing components, colours, typography and spacing. If design tokens are not yet written down, extract them into `docs/DESIGN.md` first and follow that file.
- New UI must look like it was always part of the app.
- Polish means: clear states (loading, empty, error, success), readable tables, obvious next action on every screen, no layout breaks on laptop screens.
- Any visible design change goes into the PR with before/after screenshots.

## 7. Approval gates (Edgars decides)

Any agent may do on its own: read anything, diagnose, create branches, write code and tests, open PRs, run checks and benchmarks within the test budget, review others' PRs.

**Edgars' explicit OK is needed for:**

- **Merging to main** (= production deploy). Always via PR with preview link + benchmark result. This replaces the older `AGENTS.md` line that pre-authorized deployment.
- Spending above the test budget.
- Anything that sends email to a real person, or changes sending, follow-up or autopilot logic.
- Changes to pricing, plans, user data handling, or deleting data.
- Changing the benchmark set or this file.

## 8. Reporting format (every PR and every session end)

```
TASK:        what was asked
CAUSE:       root cause found (with evidence)
CHANGE:      what changed, files touched
TESTED:      benchmark before → after; audit result; manual checks
FAILED/OPEN: what still doesn't work, honestly
COST:        provider spend and which account paid
NEXT:        the recommended next step
CONFIDENCE:  High / Medium / Low + reason
```

## 9. Definition of done

A task is done only when all are true:

- Root cause written down; fix merged by Edgars.
- Benchmark did not drop; pipeline audit for the touched stages passes.
- No new silent failure paths.
- ERRORS.md / DECISIONS.md updated.
- Report delivered in the section 8 format.

## 10. First session checklist (do once, then keep current)

1. Read this file, the README and the last 30 commits.
2. Rebuild `docs/ERRORS.md` and `docs/DECISIONS.md` from git history, failed GitHub Actions runs and PR discussions. Mark each entry with its commit or run link.
3. Write `docs/ACCESS.md`: what you can and cannot reach (repo, Actions, hosting/runtime logs, database, provider keys, test inboxes) and what's missing to do the job. **Known gap: production runtime logs are not visible yet — propose the simplest fix.**
4. Create or confirm `benchmarks/` with 5–10 reference companies; run a baseline and record the score.
5. Run the pipeline audit on the live app; list the top 3 fixes by impact on booked meetings.
6. Open one PR with all of the above and the section 8 report. Then start on priority #1.
