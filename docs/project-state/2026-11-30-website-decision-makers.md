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
