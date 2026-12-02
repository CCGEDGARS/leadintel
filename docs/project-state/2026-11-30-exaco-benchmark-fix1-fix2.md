# EXACO benchmark: Step 2 company summary and staff/Apollo buyer identities — 30 November 2026

Acceptance test: `docs/benchmarks/exaco-com-2026-11-30.md`.

## Baseline observed (production, authenticated MLK workspace, before this change)

Website Scanning → Scan website → Find buyers on exaco.com, started 13:37 local time:

- Step 2 showed only the page title ("Premium European Greenhouses - EXACO"). No business model, size, HQ or ownership; the Arcadia GlassHouse / North Park Group acquisition was absent.
- Saved people: `Scott Richey | General Manager`, `Our Staff | General Manager`, `Kim Cook | Meet the Founders`, `About Exaco | As the founder of Exaco, Andrew Cook…`. Andrew Cook missing. No LinkedIn URLs.
- Apollo Free ran (identity receipt: 4 results, 4 accepted, 0 credits) but its people stayed `pending` single first names and never joined the website names, so "Past President" never reached Kim Cook.
- Company dossier: OpenAI partial, Perplexity failed, zero facts. Its leadership query asks for changes "since 2026-09-01", so a May 2026 acquisition is outside its window by design.
- After 19 minutes: 93 Firecrawl credits, no recommended buyers. Stopped by us to save credits (manual benchmark used about 18).

## Root causes

1. `officialCompanyContactInventory` (customer/discovery-engine.js) chose the role direction for a whole page from the first card. EXACO puts a "General Manager" heading above Scott Richey only, so every later card read the line above it. Section headings ("Our Staff", "About Exaco") passed the name check and headings/sentences ("Meet the Founders", "As the founder of …") passed the role check.
2. `mergeBuyerPool` had no rule for a masked directory identity ("Kim" + `co***k`) and a confirmed full name ("Kim Cook"), so Apollo titles never reached website people. `resolvePendingBuyerIdentities` spends two searches per person and rejects any "past" role, so it can never resolve "Past President".
3. The Step 2 scan read only the homepage for a single company and produced no summary.

## Changes

- Staff cards: the role-above layout must win a vote across all cards (and still be true for the first card); section-heading words are rejected as names; headings and sentences are rejected as roles. Regression: `customer/test/exaco-staff-cards.test.js` with the recorded markdown in `customer/test/fixtures/exaco-staff-pages.cjs`, plus a role-above layout guard.
- Masked identities: `maskedDirectoryMatch` joins a pending directory identity to exactly one same-employer full name with the same first name and a surname that fits the mask, in either order. The official title stays unless the directory title is former ("Past President"), which then applies the existing `FORMER_ROLE` block.
- Step 2 summary: `backend/src/website-company-brief.js` reads up to three official pages (about/history, team, contact) through the shared page reader (direct first, Firecrawl only for a difficult page), runs one exact-name ownership search (public index first, Firecrawl search only if the index fails) and asks the workspace AI for fixed fields. A field is kept only when its quote is found verbatim in the cited source; ownership quotes must name the company. Namesake excerpts (Execo, Exacto…) never reach the model. Saved with the scan snapshot and shown as "Company summary" under the company row. Test: `backend/test/website-company-brief.test.mjs`.

## Test evidence

Customer suite: 469 failures before and after (pre-existing, environment); no new failures. Backend suite: 191 before and after; no new failures. New tests fail on the old code and pass on the new code.

## Live run on db9bc3c (PROVEN PRODUCTION), 30 November 14:5x local

- Step 2 Company summary on exaco.com: ownership (Arcadia GlassHouse, a North Park Group portfolio company, acquired Exaco Trading Co), what they do, business model, size, founded 1988, HQ 16001 Impact Way Pflugerville, phones. All sourced. Fix 1 accepted on the live product.
- Buyers: Scott Richey (General Manager, LinkedIn scott-richey-47766417), Kim Cook, Andrew Cook from the staff page; no heading people. New defects found and fixed in the follow-up:
  - "Exaco Sp. z o.o." (Poland) LinkedIn profiles (Andrzej Tabara, Maciej Krasuski) were accepted as EXACO staff: `sameEmployer` drops legal forms. Now an employer whose legal form differs from the one the company's own pages print after the brand ("EXACO Trading Co.") is a namesake (`officialLegalForms`, backend/src/public-profile-people.js).
  - "Graf Rain Barrels · Water Harvesting Products and Accessories" (a product page title) became a person: page-title identities now need a job word (`untitledPageIdentity`).
  - Kim Cook carried `directoryTitle: Past President` but a later website-card merge restored "Founder": a former directory title now persists across merges.
  - Not fixed: Ihya Boutahar, LinkedIn "Expert-comptable" at a bare "EXACO" (a French namesake). No legal form to compare; the profile location is not retained, so a country check would be a guess. Remains open.

## Live run on 35acadc (PROVEN PRODUCTION), 30 November 15:4x local

Kim Cook now shows Past President; Graf Rain Barrels and Maciej Krasuski are gone; Andrew Cook has a LinkedIn profile. Andrzej Tabara ("Exaco Sp. z o.o.") still entered through the indexed LinkedIn path in `tracePublicBuyers`, with a raw `**` title. Follow-up: the same official-legal-form rule now applies there (`brandLegalForms`), and `**` counts as malformed role markup.

## Run on 35acadc finished, 16:1x local

Paused at the 30-minute limit, 174 Firecrawl credits, no recommended buyers. Scott Richey was "On hold · Current role needs verification" (paid buttons and Proceed disabled) because the dossier recorded a role conflict between "General Manager" (exaco.com) and "General Manager, Exaco" (northparkgroup.com team page). Follow-up: `reconcile` (customer/company-dossier.js) now ignores a trailing employer phrase naming the target when comparing titles; a really different role still conflicts.

## Run on 71e47dc finished, 17:2x local

Correct people: Scott Richey (General Manager, LinkedIn), Kim Cook (Past President, held as former), Andrew Cook (Founder, LinkedIn); no Polish namesakes, no product titles. Paused at 30 minutes in review, 173 Firecrawl credits. Scott still displayed "On hold" because the job reused the saved dossier whose stored conflict list still held the old Scott entry; `obsoleteRoleConflict`, `roleConsensus` and `resolveBuyerRoleHold` compared raw titles. They now use the same employer-suffix rule. Andrew Cook was briefly held mid-run for a LinkedIn employer conflict (post-acquisition), then cleared.

## Still open (needs the live run on the released SHA)

- Live scan summary covers business, model, size, HQ and the acquisition.
- Buyers show Scott Richey #1, Andrew Cook, Kim Cook as Past President, with LinkedIn URLs.
- Dossier "since 2026-09-01" window, run duration and Firecrawl spend (93 credits baseline vs about 18 manual).
- Rabia Kh***i and Katarzyna G. (Apollo only, not on the website) have no full names without a paid lookup and are not shown as buyers.

## 1 December · website directory missing beside one saved buyer

The previous roster test supplied preformatted Markdown and injected staff links. The customer saw one buyer and no directory. Reading the published EXACO HTML through the direct adapter reproduced an empty directory: indentation inside the name heading placed the Markdown marker on its own line. The old saved-result recovery also stopped when even one buyer existed. The screenshot does not establish which pages the customer's job retained.

The direct adapter now keeps heading text attached. Terminal website jobs project the roster from their own retained read receipts on reopen. A separate direct directory read can save the roster if that page was never captured. Neither path requires re-running contact research. Public navigation links and cookie controls did appear as people during the full HTML replay, which led to an additional staff-section parsing correction. The actual homepage and staff-page capture returned all eleven published name/role pairs, with Scott, Andrew and Kim as full identities in the controlled runner. The ranked shortlist, published roster and contact evidence have distinct counts.

Regression coverage: backend/test/website-decision-makers.test.mjs and backend/test/website-ranked-buyers.test.mjs. Customer acceptance requires observation of the original authenticated saved run.

## 2 December · finished shortlist with three contacts and no staff directory

The screenshot shows three ranked contacts after 2:49 and 17 saved checks. PR #1142 verified the queue, clock and completion display. Its test allowed a successful shortlist with no directory. The earlier EXACO fixture supplied the staff link in the provider response. Neither case exercised missing navigation. The production record does not establish which provider omitted the page or whether this was a restored result.

The shortlist worker previously marked completion unconditionally. Find buyers reused a terminal scan, and the separate directory repair saved the roster without ranking recovered managers. The worker now tries the official homepage and linked staff pages before finishing a shortlist missing its directory. A missing directory leaves the results available with an explicit gap. Find buyers can repair an existing incomplete directory on the saved job and persist eligible people for Proceed. Reloading alone remains read-only.

The public EXACO staff page still listed eleven distinct names and roles on 2 December. The controlled EXACO worker regression omits the staff link from the provider result, replays the official HTML via the direct reader, checks all eleven roles, verifies the merged Apollo identities and holds the former president. A second case checks an unavailable directory with surviving contacts. The authenticated local browser regression exercises Find buyers and reload on a saved job lacking both the directory receipt and ranked contacts. No customer session or end-to-end live EXACO provider run was used for these tests.

An additional replay used Firecrawl's retrieved current homepage links and current staff-page Markdown with the repaired directory reader: it followed the published staff link, returned all eleven roster entries and produced six sourced candidates before external identities or ranking. A separate controlled case blocks the direct reader and recovers the eleven staff entries via a domain-restricted search and the job's already-authorized page reader.

## 2 December · published dealer contacts

The 3:04 EXACO run collected 11 website staff and shortlisted six people. Its identity checks left Claudia's surname unresolved, and the card displayed the configured VP Sales buyer role beneath Michael's published Sales Manager title.

Find buyers now checks company documents when an official management contact has only a first name or a role conflict. Up to two domain-scoped searches and two new document reads use the existing shortlist deadline. A first-name match requires agreement on the published role and a single full name. A signed company bulletin can resolve the name even when it publishes no email. The shortlist and selected profile keep the contact ID, the quoted evidence and the document URL. An explicit Find buyers click can update an older saved scan. Reopening it for viewing starts no research.

The EXACO workflow regression uses the published dealer-list rows for Claudia Hausken and Andrew Cook. The Chromium regression reopens a saved scan, runs the document review and opens the resolved person's profile. A published address establishes attribution. Mailbox deliverability requires separate evidence.
