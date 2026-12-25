# Foreign word library

Owner request, 23 December 2026: collect an internal library of foreign words and update it every time a missing
word causes a mistake.

A buyer is lost when the product does not know a local word: a job title ("Prokurist", "Sjakbajs"), a staff-page
address ("/ansprechpartner/") or a search term. The library is the record of those words and the check that a word,
once learned, is never lost again.

## What is in it

- `cases.json`: one case per word or word group. Each case gives the language, the kind (`title`, `staff-page`, `about-page`,
  `contact-page`, `management` for a word that marks a person as management on a staff page, `heading` for a page heading that is not a name), a few examples, what the product must read them as, when and where the gap was seen, and the
  mistake it caused.
- `customer/test/word-library.test.js`: runs every case through the same ranking and page-address checks the
  product uses. It runs in CI on every change.
  Every live title is also read through the staff page reader, under the name and as a heading above it.
- `scripts/word-library-harvest.mjs`: lists job titles that get no buyer role and are not yet a case.

The words themselves stay where the product reads them: `LOCAL_TITLE_WORDS`, `LOCAL_STAFF_PAGE_WORDS` and
`LOCAL_CONTACT_PAGE_WORDS` in `customer/discovery-engine.js`, and the search words in
`backend/src/scout-local-search.js`. The library does not hold a second copy of them.

## Status of a case

- `live`: the product reads every example correctly. The test fails if that stops being true.
- `waiting`: a measured miss that is not fixed yet. The test fails the day it starts to read correctly, and asks for
  the case to be marked `live` with the change that fixed it, so the register never claims a fix that is not there.
- `roles` (optional): the buyer roles of the seller the case is about, when the word only counts for some sellers
  ("Category Manager" for a producer looking for distributors). Such a case expects `any` or `none`.
- `expect: "none"` is a guard: these examples must never get a role or count as a staff page (trades, juniors, sales,
  product pages). Add to a guard whenever a new word could reach too far.

## When a missing word causes a mistake

1. Add a `waiting` case with the title or address exactly as the page printed it, the language, the date, where it
   was seen and what went wrong. General words only (rule below).
2. Add the word to the product's table (never a new branch in the ranking code). Check the sibling lists too.
3. Replay the saved staff pages through every reader, old code against new: nobody who was kept may be lost. The
   replay scripts and the list of saved pages are with the Scout work (`/mnt/project-files/tools/scout-replay/`).
4. Mark the case `live` and name the pull request in `fixedIn`. Both changes go in the same pull request.

A title that only a people directory prints (a machine translation) carries `"readFrom":"directory"`: it is ranked, but the
staff page reader is not asked to read it.

## Finding candidates before they cost a buyer

Saved buyer runs keep the title of every person a page named, also those the ranking dropped. Read the titles (never
the names) from the production database, read-only:

    SELECT substr(j.domain,-3) tld, trim(json_extract(p.value,'$.title')) title, count(DISTINCT j.domain) domains
    FROM buyer_research_jobs j, json_each(j.result_json,'$.buyerDiscovery.pool') p
    WHERE j.status IN ('complete','needs_review') GROUP BY 1,2

Save the rows as JSON and run `node scripts/word-library-harvest.mjs rows.json`. A person decides which candidates are
real buyers; nothing is added automatically, because a wrong word spoils every search.

Also check that search and ranking agree: every title `localRoles` in `backend/src/scout-local-search.js` searches for
must get a role from the ranking. On 23 December 2026 eight searched titles did not (they are `waiting` cases).

## Search words and page phrases

`search-words.json` is the one list of words the product may search with or look for on a page, per language:
what a partner calls itself (`partner-name`), page names (`partner-page`: "Bliv forhandler", "Händlersuche"), signal
wording (`partner-signal`), words of the deal (`deal-term`), words a seller uses in its own profile (`profile-term`),
buyer types by sector (`buyer-type`), event words (`event-term`), invitations to ring the company (`call-us`), industries as rankings name them (`size-list`) and guards (`guard`: words that must never switch
partner search on, such as "distribution board"). `partnerKind` uses the same keys as the Setup step
(`PARTNER_KINDS` in `customer/market-engine.js`), so a word can be switched on by the user's own choice of partner.

Status of an entry:

- `draft`: written from language knowledge. Never read by the product.
- `sourced`: printed on a real page; the source is described (kind and number of pages, never a person). Still not
  read by the product until someone has opened the page and a reader exists.
- `live`: the product reads it. The entry names the reader (`readBy`) and the change (`fixedIn`), and the test proves
  it. The test also fails the day a waiting partner word starts to be read, and asks for it to be marked live.

Rules: a local form must come from a page in that language, never from translating an English phrase. A reader
(market research, Scout, the page readers) takes its words from the `live` entries of this list and keeps no private
list. The live entries are the English partner words, the call-us phrases and the size-list words; everything else waits.

## Rules

- General words only. Never a person's name, an e-mail address, a phone number, or a customer's own wording. Where a
  word was seen is written as a description ("2 Danish contractor sites"), not as a list of people.
- A word is a language fact, never a per-customer case. It must be right for any seller in that language.
- The same word list must serve the readers, the ranking and the search. Before adding a word to one list, look for
  the sibling lists.
- A change that widens which pages count as staff pages needs the saved-page replay across all readers, including
  the roster reader.

## First measurement (23 December 2026)

Titles in saved buyer runs, read-only: 24 Danish sites (79 runs) and 15 German sites (25 runs). Of 66 Danish
management-level titles 25 got no role; of 34 German ones 16 got none. Some of these are right to leave out (quality,
sales, engineers); the ones that look like real buyers are the `waiting` cases. Nine saved titles still carried a
name, phone number or e-mail in the title text, which is a reader fault and not a word gap.
