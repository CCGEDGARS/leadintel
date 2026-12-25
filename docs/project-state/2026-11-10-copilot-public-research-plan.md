# Ask LeadIntel public research implementation

Owner-authorized 10 November: investigate supplied websites/profiles and professional contacts using configured Firecrawl and Apollo identity discovery. Exclude paid contact reveals/verification. Preserve chat's advisory boundary, operational records, saved drafts, credentials, workspace isolation and dedicated sending controls.

The existing turn reads only two explicitly supplied URLs, searches twice, and does not read discovered pages. Follow-up pronouns do not resolve an actual target before the initial search. Add one durable, read-only chat research job: chat acknowledges the job, the minute scheduler executes bounded checkpointed public operations, and the conversation restores its progress/result after reopening. Use the existing public extraction fallback, grounded/Firecrawl search and identity-only Apollo adapter; never import a paid contact adapter. Reuse the shared name/contact query builders, including the three public Gmail searches. Public Gmail listings do not authorize mailbox access.

Research plans are bounded (14 searches, 12 source reads, one Apollo discovery, two real failures per operation, 15 minutes per explicit run). Successful checkpoints are reused; cancellation, membership/session revocation and chat deletion block late writes. Meter saved job content using the existing storage allowance. Retain original target and source scope through follow-ups; a newly supplied target excludes earlier unrelated sources. A source summary is distinct from a read page and neither a directory listing nor a completed task proves an exact-person contact. No paid reveals, settings changes, contact/CRM writes or sending.

Acceptance requires real authenticated HTTP/SQL registration, app.scheduled execution, discovered-page reading, retained target and Gmail queries, fallback and Apollo permission receipts, honest partial failures, same-job reopen, deletion/revocation isolation, unchanged operational data, no paid endpoint calls, browser progress/results, full CI and exact-main production proof. Controlled evidence and actual customer yield are separate. Earlier automatic-review restrictions on exporting private Beumer diagnostics remain in force and are unrelated to this implementation.

Prevention checks now cover atomic job/chat publication under quota failure, revision-protected Stop/Continue, noncooperative late responses, authority revocation, synthesis retry without repeating source operations, and shared minute-scheduler admission alongside two Buyer jobs. The combined invocation prepared 517–520 statements, within the existing 900-statement safety boundary. Long conversation reads retain the newest 100 messages in stable order so follow-up research cannot silently fall back to the first old target. The browser acceptance closes the queued chat, executes the registered scheduler, then restores the same result in a fresh authenticated browser; controlled credentials exercise the actual Firecrawl fallback and identity-only Apollo endpoint. No real paid reveals or outreach are used in these tests.

Local acceptance: 5,884 customer tests passed (two environment-dependent skips), 151 focused Copilot/scheduler/storage tests passed before the final synthesis checks, and the final 134-test Copilot/scheduler run including mandatory Chromium acceptance passed with zero skips/failures. The focused 67 customer Copilot tests and static build passed. The actual answer pipeline consumes retained evidence without restarting shallow searches. Production status remains subject to exact-main CI/deployment/release-proof gates.

## 25 December 2026: a research plan for questions with several parts (owner-approved)

Measured before the change with a free dry run: "Which US trade show should SAF Tehnika attend in 2027, who exhibits there, and which public buyers should they meet?" got one search. When the planner named the company, that search was only its name and domain, so the question itself was lost. The final answer had 33 seconds.

- The planner now also returns up to 6 parts, each with 1 or 2 searches. A request for one named person's contact details keeps the fixed contact plan above, and saved reference companies keep theirs. A planner reply without parts works as before.
- The small model of the connected AI copies passages from each page that was read. Code keeps only passages that are on the page word for word. Without the small model the lines that share most words with the question are kept.
- After each round a review marks every part answered, partial or open, names what is missing and asks for new searches or pages (3 rounds at most, 30 searches, 42 pages, 40 sources). "Continue" adds two rounds.
- The report has a slice of its own (125 seconds, about 900 words). It lists the sources it cites, in order, and names figures that no saved source carries. A part that stays open makes the job incomplete; pages that refuse do not.
- Planned jobs work in slices of 110 seconds and read 3 pages at a time. The $5 checkpoint, Stop, Continue, membership checks, no paid contacts and no writes outside the chat are unchanged.
- The chat offers "Research deeper" for questions with several parts or about a trade show, competitors, tenders or public buyers. The click always starts the research. A "find companies" request about a trade show is no longer turned into a company list, because a list has no field for the show.

Not proven by the controlled tests: how good the answers are with real sources. That is measured with one paid question after release (SAF Tehnika question, at most $5, 8 of 10 key facts).

## Lists started from Ask LeadIntel (25 Dec 2026)

- A reviewed list task researches like a list started in Companies: Scout, contract winners, second tries, AI web
  searches on the $5 ledger, no 45-minute window (`backend/src/company-list-task.js`). Lists saved earlier and
  workspaces on free research only keep the bounded route.
- An operation allowance the user typed stays a hard limit. The recommended one is a gauge; the brake is $5 of AI
  research, and every further $5 is its own approved step on the task card.
- A saved Flow is optional. "Current setup" is the workspace's own Profile and Strategy, frozen at review.
- The review card fills in 10 companies, in-app output, decision-makers per company and the country named in the
  request. Paid contact research is off unless the user asks for it, and phone requests still ask.

## 25 December 2026: first live exam (SAF Tehnika question)

Deep research scored 7 of 10 benchmark facts for $0.41 (plus $0.11 for the quick answer before it). It missed the seller's existing distributor and two public buyers, and it printed four sourced figures as "not in the saved sources".

- The planner now adds a part for existing distributors, resellers and partners when the request is about where to sell, exhibit or find partners or buyers.
- The figure check joins thousands on one line only, and accepts "$245.4M" for a source that prints "$245,423,481.58".

## 25 December 2026: whole exhibitor lists and US public buyers (owner-approved)

The second live exam scored 6 of 10. Measured cause: the show's exhibitor list was opened three times, but a page note holds at most 14 passages, so about 10 of 185 exhibitors reached the answer. US buyers came from general searches and differed on every run. Code: `backend/src/copilot-research-sources.js`.

- An exhibitor list page is parsed whole with the reader the event campaigns use (`printedExhibitors`), up to 300,000 characters. A list longer than the ordinary 60,000 characters is read once more, directly and free. Every company is saved with its booth in one source of at most 14,000 characters.
- The AI then sorts the list: up to 30 companies that matter get their full entry, and up to 6 that sell several makers' products are searched together with the subject company. Code matches the list against the other sources, so an existing partner on the list is named.
- When the request asks for public buyers in the US, the planner gives the words buyers use for the product. Fixed searches cover each kind of public paper: request for proposals, capital plan, board decision, bid. The buyer's own site is read before portals.
- A budget or tender PDF is read up to 150 pages and 300,000 characters. Before, more than 40 pages was an error and the paid reader gave the first ten pages. The source title says how many pages were read. The model gets the stretches that share most words with the question; copied passages are checked against the whole document.
- A website the planner guessed that never names the company is not used as evidence.
- Limits are now 44 searches, 60 reads and 48 sources. The $5 checkpoint is unchanged.

Limits: a list is recognised only when it prints at least five companies with a website of their own. Lists built by script or behind a login still give ordinary page notes. There is no open nationwide register of US state and local tenders, so a buyer that prints nothing findable stays unknown.

## Where a partner is based, and what a board decided (25 December 2026)

The third SAF Tehnika run scored 9 of 10 and made two mistakes.

- A British distributor was listed as a US partner. The page prints its registered office, "operating across the UK and Ireland" and a +44 number, but a page note keeps only passages that answer a question, so the review and the report never saw them. `printedBase` now copies up to three such passages and the phone country codes from the page itself and puts them first in the note. Public papers and PDF files are left out, because they name many addresses. The report lists a partner under a country only when a source says that it sells there.
- A board's approval of a reimbursement request was written up as the date of the purchase. The note held both facts; the report format had no place for a decision that is not a purchase. The report now says what was decided in the paper's own words.

The first fix is tested with code on the exam's own pages. The second is an instruction to the model and has not been measured, because no further paid run was approved.
