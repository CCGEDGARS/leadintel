# Website Find buyers: decision-maker run — 30 November 2026

Owner decision, 30 Nov evening. Step 2 Website scan → Find buyers must scan the site and show the decision-makers with free contact details, at least as well as `docs/benchmarks/exaco-com-2026-11-30.md`. TREG and paid Apollo/Hunter are not part of this step.

## Why it produced nothing (observed in production on 0d1d92d, MLK workspace, exaco.com)

1. **Roles.** The workspace describes its buyers in prose. `buyerSelectionRoles` cut it at commas, so the "roles" were sentence fragments ("the CEO approves. At distributors the VP Sales …"). No title matched: Scott Richey, Andrew Cook and every other person scored "Role 0/20 · No supported role match", nobody qualified, and the decision-maker list was always empty.
2. **Leadership titles.** "General Manager" and "Founder" were not treated as company leadership, so a small company's top people did not match "Executive leadership" either.
3. **Run shape.** Website Find buyers started full research: dossier with two AI providers, a contact plan with metered searches for every person, a 30-minute window. Runs ended paused with 170+ Firecrawl credits and an empty list.

## Change

- `decisionMakers` run (website Find buyers only; `customer/buyer-research-jobs.js` sends it with the scan id; `backend/src/buyer-research-store.js` accepts it with full research and a scan id): official pages → people (Apollo free, domain-anchored searches, LinkedIn profile reads) → free public contact checks (public index search, direct page reads) → AI review → done. No company dossier, no metered contact searches; the run is complete once people are found (`backend/src/buyer-research-runner.js`).
- Prose buyer descriptions yield role titles (`buyerRoleTitles`); a short list is kept as written.
- General Manager, Founder, Co-founder and Proprietor are leadership; with equal scores the person running the company ranks before a founder-only title.

Tests: `backend/test/website-decision-makers.test.mjs` (HTTP start → runner slices; fails on main), `customer/test/buyer-role-titles.test.js`, updated `backend/test/website-ranked-buyers.test.mjs` (browser journey: no dossier).

## Known system issues to fix later (owner asked to keep them in view, 30 Nov)

| Issue | Impact | Proposed solution |
|---|---|---|
| Stage display contradicts itself; Resume does not say what remains or what it costs | Users cannot tell what happened; paying to resume is a blind bet | Honest stage states; show remaining work and expected cost before Resume |
| People extraction relies on many site-layout rules | Each new layout lets junk in or drops people | Domain-anchored evidence, with one AI review as the final gate |
| Several contributors change the same Buyers code on the same day | Changes can silently undo each other | One owner for the Buyers path and a live check after every merge |
| Full research (other entry points) still runs dossier + metered contact plan with a 30-minute window | Slow, expensive, can end empty | Apply the decision-maker shape or show partial ranked results when a run stops |
| 469 customer / 111 backend (with a local `unpdf` stub; 191 without) known failing tests | Real regressions hide in the noise | Committed baseline file and script (AGENTS.md rule 4), then reduce the backlog |

## 1 December amendment for Step 2

A website scan ends with its summary and project fit. Find contacts starts a separate management search. In full research mode the selected reasoning provider plans from saved evidence, then up to three gap searches run concurrently through the shared search router. Perplexity searches the public web and Firecrawl handles LinkedIn discovery and difficult page reads. The official-site pass prioritizes staff routes and reads up to eight pages. Apollo Free supplies identities before individual contact checks and evidence review. Show up to four priority contacts from a roster of up to ten. Paid email and phone reveals require a separate request.

Exercise both a fresh scan and a reopened scan in the website-ranked-buyers browser tests. The website-decision-makers HTTP tests cover the order of provider calls and the legacy saved-scan path. The historical EXACO comparison records approximately 18 Firecrawl credits and gives no elapsed time. Fixture timings measure application execution with simulated providers.

Each finished phase saves its checkpoint. When the worker has enough time left, it reacquires the same job lease and starts the next phase immediately. A regression test requires Apollo identity discovery in the first scheduler tick with sufficient time. Step 2 credits a completed targeted official-site read in its progress display. The full Buyers workflow retains its broader official-source coverage criteria.

On 1 December, a replay of the actual EXACO staff page and all four Apollo Free records through the buyer job kept only Scott Richey, Andrew Cook and Kim Cook. The staff parser discarded first-name cards and the buyer-role filter discarded supporting directory identities. The website panel also omitted its other-contacts list whenever anyone ranked as a priority. The regression now checks the identities returned by the saved job on fresh and legacy scans. With the same two inputs, the revised job retains those three full names plus five partial identities (Claudia, Michael, Jodie, Rabia and Katarzyna). Scott ranks first and Kim retains her Past President title. This replay covers two sources. Ryan Sullivan and Marian Young require separate evidence, and elapsed provider time and production coverage require a live run.

## 2 December · separate the management shortlist from contact research

The 1 December directory recovery restored all eleven EXACO staff in the controlled replay. The owner's subsequent run showed the eleven staff by 6m 29s, but contact checks and an evidence review continued. At 13m 38s the UI showed 86 Firecrawl credits, two priority buyers and one accepted email. The earlier acceptance test required a company-wide contact pass, so it could pass while this user outcome failed.

New Step 2 website scans stop at company evidence and project fit. Find buyers runs official-source and identity discovery within a five-minute elapsed budget and keeps the ranked results and published directory. It excludes the automatic per-person email, phone, Gmail and final contact-review stages. Proceed opens the standard buyer profile and requests public checks for one person from the saved job. The same selection reopens the existing profile job. Paid actions retain their individual approval gates. Older saved full-research jobs keep their original receipts and controls.

The measured acceptance target is 3–5 minutes from the Find buyers click, including queueing. Record production timings separately from the captured EXACO and signed-in scheduler/browser tests. No provider timing can be inferred from replay speed.

### First-name profiles after Proceed

EXACO listed Michael as Sales Manager. Opening his card used to send a first-name record directly into contact checks that require a full identity. The browser test opened a fully named buyer and the EXACO test stopped after creating Michael’s job. Neither exercised this gap.

A selected partial identity now checks its published source and searches for its full name using the employer and role. A supported match continues under the original person ID. The profile explains an inconclusive search and lets the user retry it with Refresh. Reopening an existing result reuses it. The EXACO scheduler regression and signed-in Chromium journey cover the inconclusive result, targeted retry and successful identification with controlled source data.

## 2 December (owner spec) · contact details in the list, paid lookups per person

This amendment replaces the "shortlist without contact research" rule above. The owner's specification for Step 2 is as follows.

- **Find buyers** lists up to 10 management-level people. Each person shows every contact detail found by search (Perplexity), Firecrawl and Apollo Free, with its source. That means e-mail, phone and LinkedIn.
- **Surnames.** First-name managers get their full name resolved during Find buyers, before the list is shown.
- **Firecrawl e-mail lookup.** Every listed manager with a full name gets one batch lookup, capped at 30 Firecrawl credits per company. Misses cost nothing. A found e-mail is reused after Proceed and Refresh, with no second charge. People who were only checked at 0 credits are checked again.
- **Paid lookups.** Apollo paid and TREG are never used in Find buyers.
- **Proceed** opens the person view with four buttons: Paid e-mail, Paid phone, Refresh and Proceed (to messages). Refresh checks again for anything missing from the list step. Paid e-mail and Paid phone try Apollo first when Apollo Free matched the person, and TREG otherwise or as the fallback. They never charge twice when the first one succeeds.
- **Run window.** Eight minutes.
- **Reference.** Done by hand with Claude and Firecrawl on exaco.com (2 Dec): 6 staff-page managers and 2 owner-level people, verified e-mails for 5 of them (scott@, andrew@, kim.cook@, claudia@exaco.com, ryans@northparkgroup.net), about 29 Firecrawl credits, about 10 minutes. The app must match this or do better on people found, contact details, time and credits.

## 2 December (owner amendment, evening) · first-name staff, staff research, paid fallback

Case: in the owner's run, Michael (Sales Manager) and Claudia stayed first-name only. The person view then blocked Paid e-mail, Paid phone and Proceed. Kim Cook had no LinkedIn link, although the app's own query returns her profile first.

Evidence (hand checks on 2 Dec):
- Apollo Free returns first names with masked surnames ("Jodie M***a"), so it cannot supply surnames.
- The LinkedIn company "People" page cannot be read by Firecrawl or by any compliant app path.
- SignalHire lists "Michael Cook · Exaco Trading · Regional Sales Manager". ZoomInfo lists "Michael Cook · Operations Coordinator" next to "Kimberly Cook · President".
- michael@exaco.com passed a mailbox check; michael.cook@ and a made-up address were rejected.
- The surname search failed because it added `"exaco.com"` to every query. Contact-data sites name the company ("Exaco Trading"), not the web address.

Owner decisions:
- **Probable surname.** A surname that appears only on contact-data or listing sites counts when the first name, a company-name variant and the role appear together, and every such result agrees. It is shown as "probable surname" with its sources, never as confirmed. This is sourced, not inferred, so it is consistent with the Step 2 rule.
- **Company e-mail pattern.** Use the pattern only when at least two verified colleague addresses agree, and they make up two-thirds of the known ones. The address is used only after a mailbox check passes and a made-up address at the same domain is rejected. It is labelled "from the company's e-mail pattern, mailbox verified" and is never presented as published. Each check costs about 5 Firecrawl credits, with at most 5 people per company.
- **Staff Research.** Staff listed on the website show "In buyer list #n" or a Research button, which runs the per-person research (the same path as Proceed).
- **Parent company.** People whose employer on record is another company (owner, parent, investor) are listed separately and do not take one of the 10 places.
- **Paid e-mail.** Apollo goes first when Apollo Free matched the person, Treg first otherwise; then the other provider is tried. The first contact found ends the sequence. A provider other than the saved default asks for approval. Automatic research still uses only the saved provider.
- **Paid phone.** Apollo first. When Apollo has no record of the person, Treg searches instead. The Apollo → Treg fallback after a definitive Apollo miss now works when Apollo is the saved provider, as the phone dialog already promised.

Kim Cook's missing LinkedIn is still open. Replaying the app's matcher with her two real search results picks linkedin.com/in/kim-cook-4b46346. The cause in the owner's run needs that run's saved job.

Tests:
- backend/test/probable-surname.test.mjs
- backend/test/buyer-email-pattern.test.mjs
- backend/test/additional-contact-services.test.mjs (Treg e-mail fallback, Treg phone fallback)
- the roster status check in backend/test/website-ranked-buyers.test.mjs

## 3 December · owner run on exaco.com, and owner decisions

Owner run (screenshots, 13:36): 11 of 11 staff with sources, 6 managers, 5:33. Missed against the benchmark: the Arcadia GlassHouse acquisition, Michael's probable surname and michael@, Kim Cook's LinkedIn, the owner level. Rabia (Apollo free only) showed no source.

Cause found (controlled live searches, 3 Dec, Firecrawl):
- Both the ownership search and the surname search used the brand "EXACO". `"EXACO" acquired OR …` returns nothing; `"Exaco Trading" acquired OR …` returns the acquisition five times (Ryan Sullivan's post, the LinkedIn company page). `"EXACO" "Michael" "Sales Manager"` finds no surname; with "Exaco Trading" it finds SignalHire "Michael Cook". The trading name only reached the search when the contact page happened to be read in that run; the LinkedIn company page was ignored because it is not on the company's own domain.
- How the earlier tests passed: they supplied "Exaco Trading" through the Apollo pool or a contact-page fixture, the condition the live run lacked.

Fix: the LinkedIn company page address (`linkedin.com/company/exaco-trading-co`) counts as a name source when the result names the company's own website; the surname step searches for it once when only the brand is known; the ownership search uses the longest name on the company's own pages ("EXACO TRADING®" in the homepage footer). Tests: `backend/test/probable-surname.test.mjs`, `backend/test/website-company-brief.test.mjs`.

Still open: why michael@ was not shown (the pattern step works on the replayed EXACO data; the run's saved diagnostics are needed), Kim Cook's LinkedIn (same), owner-company people (Ryan Sullivan) are not yet searched once an owner is found.

Owner decisions, 3 Dec:
- Any website, related to the workspace or not, gets the full Step 2 result. Company fit is information only and never stops or shortens the buyer search.
- On the list the per-person button is **Open**. **Proceed** means only "proceed to Messages".
- A former officer (Apollo "Past President") is a background contact: shown apart, not one of the ten.
- People found only in Apollo's free search say so on their card.
- The website roster is grouped: In buyer list (Buyer #n), Background, Not researched yet (Research button always visible).

## 9 December · Danish contractor staff pages (Ercon → Denmark)

Case: no Step 2/5 reference existed for Ercon's market, only EXACO. Three staff pages from the Denmark Step 4 comparator (Vesti Olsen, Kaj Bech, CPH Steel) were read with Firecrawl (about 9 credits) and replayed through `websiteOfficialStaff`, `officialStaffRoster` and `managementShortlist`, the code Step 2 and Step 5 share. Every page publishes name, title, email and (two of three) phone per person.

Why earlier tests passed: the EXACO and Nordic-title fixtures use heading-pair cards with first-name addresses. None had linked names, initials addresses, department headings above cards, phone and email on one line, or a staff directory on `/kontakt`.

Causes, fix and before/after numbers: `docs/ERRORS.md` (9 Dec entry). Regression: `backend/test/danish-staff-pages.test.mjs` with the saved pages in `backend/test/fixtures/danish-staff/`.

Still open: a live Step 2 and Step 5 run on these three companies in the Ercon workspace (provider timing, Apollo Free merge, LinkedIn matching), and owner approval of a frozen Ercon Denmark Step 2/5 reference.

## 17 December 2026 · Current roles in the website management shortlist

The 3 December former-officer rule was covered by the main buyer engine. The independent website management path also ranks saved contacts and directory candidates. It rejected only a subset of historical titles and folded newlines before splitting the preferred roles. On dfef9f75 a controlled two-place saved list chose a CEO and an ex-CEO ahead of a requested current project manager. A single-role preference test could not catch the newline failure.

Split role preferences first and reject explicit historical titles in either role field before scoring. The view does not rewrite saved identities. Existing runs that already dropped another manager cannot recover an absent person by reranking alone. Test website-management-current.test.mjs covers opening the saved job through SQLite and the CRM view, source retention, workspace isolation, Nordic titles, and the eleven EXACO staff. The three saved Danish pages retain the same roster counts and ranked names. A fresh live-provider job remains separate acceptance evidence.

## 21 December 2026 · Repeated profiles in a Scout Buyer job

The 9 December staff-page check covered the website parser. A later scoped check discarded a person whose linked name and role appeared in two department grids. The replay reproduced that loss after extraction even when the parser found the correct person. Matching a short mailbox by substring also confused it with a longer address.

On a fresh authorized company selection, verify the job’s own official page and keep repeated cards only if profile, name, full current role and channels agree. Conflicting legal employers, incoming roles, shared channels and different profiles stay unresolved. The work address must match as a complete address. [Regression tests](../../backend/test/scout-buyer-evidence.test.mjs) cover the assignment and the restored company’s independent review. The [dossier controls](../../backend/test/scout-buyer-dossier.test.mjs) also exercise a previously saved directory claim and an ineligible second provider. Signed-in SQL and browser replays used fictional contacts. No live seller, provider or delivery acceptance follows from those checks.

When a [Scout roster](../../backend/test/scout-buyer-evidence.test.mjs) spans a group, check the full employer caption and the enclosing date context before joining fields. Preserve a published channel when a heading repeats the current card’s exact title. Hold a duplicate in a past or future section, including inflected labels for former and incoming staff in the supported languages. Continue to keep the untouched page as the source record.
