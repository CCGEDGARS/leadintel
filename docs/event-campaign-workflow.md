# Event and email campaign workflow

Both optional setup cards now appear at the end of Profile (Step 2), before the next-stage action. The event card contains event facts and audience choices; invitation/meeting detail is expandable and can be completed in Messages. Existing saved events and campaigns remain available.

## Start with the seller profile

Confirm the existing targeting and research answers. For a new event, the seller's ideal customer and buyer-role answers prefill empty event targeting fields. Save draft requires only an event name and safe URLs. Save & use / choosing recipients requires a named, dated event; stand/meeting point/value are checked when invitations are prepared. Activation alone starts neither research nor sending.

Choose event audience: existing participants, outside prospects, or both. Add participant source URLs for the exact edition. Company listings do not confirm an individual person's attendance. Source pages that cannot be read, lack exact-edition evidence, or are restricted leave attendance unknown.

## Choose companies in the shared selector

Use the event's Choose recipients & next step action to open the shared campaign recipient picker with the saved event ID. The email card supports one company, CSV lists (`company,website` plus optional `name,email,title`) and existing CRM companies/contacts.

Select Use my companies, Find companies for me, or My companies + find more. Desired system-discovery count is 1–50 companies; people per company is 1–4. Existing list selection still supports first N, all loaded/imported companies or a specific selection (campaign maximum 500). Company count and recipient count are displayed separately. Supplied targets stay selectable with research gaps; automatically discovered additions require the existing qualification gates. Mixed mode requests only the missing amount and reports shortfalls. No weak result is invented to complete a quota.

Research route saves the brief and opens the existing Companies research stage. Run research uses the configured customer tools. Quick research uses limited source checks and individual supplied-company batches; Market Research uses the standard pipeline; Deep Analysis allows up to three scoped evidence-acquisition passes, including existing verification/fit reasoning and followups. Participant-only runs omit generic event-irrelevant broadening and count only companies with positive exact-edition participation evidence. Provider failures, missing targeting confirmation, evidence gaps and budget-limited shortfalls are reported.

Review campaign buyers uses the existing decision-maker discovery. Use the displayed contact cap for initial selection; recipient selection remains reviewable. The direct writer route makes no research calls. Missing emails do not block writing, but existing contact and delivery eligibility requirements apply before sending.

## Messages and delivery

Step 6 contains campaign templates or the event-linked writer. Edit event details here without restarting the process. Event bulk invitations are derived from the live saved event and CRM evidence: company-listed participants receive meeting wording; unknown outside prospects receive an invitation to consider attending, supported by the user-provided reason and registration information. Individual event invitations retain their existing manual evidence-review panel, including person-confirmed attendance when evidence is explicitly reviewed.

Each event member's draft shows attendance status and available source/excerpt/check date. The Writing Assistant receives event and attendance context. Event revision/fields and attendance evidence enter the server approval fingerprint: editing or archiving an event blocks stale approval/send/queue authorization until re-review. Non-event campaign fingerprint format remains compatible with existing approved records.

Review subjects, recipients and messages; explicitly approve drafts. Queue or manual send requires separate delivery authorization. Existing CRM, mailbox connections, suppression policies, schedules and workspace isolation are reused. This feature does not initiate outreach on its own.

## Verification

Regression coverage includes Profile placement, unfinished drafts, conditional exhibitor/visitor fields, source/depth/count save/reload, mixed quota completion, quick batch counts, edition/negation evidence, event-linked approval invalidation and account-switch cancellation. Full customer and backend suites, build and production release-integrity proof are required for release. No real customer email is sent in verification.

## Optional website-first preparation (1 November 2026)

The existing optional Prepare event card now starts with an event website and Analyze event website. It uses the existing public Firecrawl scrape route, suggests a page title and participant-directory links, and retains a bounded source receipt in the saved event. Only one unambiguous future ISO date is suggested; city, country, date ranges and other date formats require manual confirmation. Existing field values are preserved. Late results are discarded after form edits, event selection changes or workspace changes. Failed/empty extraction leaves manual preparation available.

New UI events default to attending and system discovery. Saved exhibitor events retain their role. Audience choices are relevant event participants, business partners across the country, or both. The official website enters participant research; countrywide research retains the active seller's industries without a manufacturing default. Historical extracted text does not establish current-edition or personal attendance. Existing recipient, buyer, approval and delivery controls remain responsible for the rest of the flow.

## Connected event setup audit (8 November 2026)

Profile uses one primary **Save & choose companies** action and a secondary Save draft. Event details and audience targeting remain visible; participant sources, extra research choices and meeting details are collapsible. A single selected target country prefills only new events. Existing saved roles, event facts, source receipts and audience settings are preserved. Duplicate activation controls are retired; optional company-search context controls remain under Manage saved event.

Website analysis uses the authenticated workspace public-first Firecrawl service, with no shared-key fallback. Failed reads leave manual entry available, and late results cannot overwrite edited fields. Missing required fields are named and focused. Saves and recipient handoffs are single-flight; failed or stale workspace acknowledgements cannot navigate, and a canceled campaign switch is reported accurately.

Explicit campaign navigation restores the saved company state before loading Messages and Delivery. The controlled authenticated Chromium regression begins in Profile without visiting Companies first, saves and reopens an event, checks desktop/mobile layouts, hands its audience into shared company selection/research, prepares and approves a conditional event invitation, and reopens unsent Delivery. It uses synthetic public-source fixtures and real local SQLite/session/CRM routes; no real event or contact is inserted into the customer workspace and no email is sent.

The selected saved email campaign is also retained in workspace discovery metadata (`emailCampaignSelection`, bound to the workspace ID). A fresh browser restores that acknowledged selection through the campaign API; a foreign workspace pointer is ignored, and choosing New campaign clears both local and persisted selection. Event and campaign records remain the authoritative data; this pointer stores no draft, contact data or send authorization.

## End-to-end flow audit (6 December 2026)

Walked Profile → Save & choose companies → recipient selector → Companies research handoff → Buyers → campaign writer → approval → Delivery in the controlled local browser fixture. Fixes:

- **Dead end in Messages.** An event saved without "Why should they meet you?" (and, when attending, a meeting point) could travel the whole flow, then *Prepare missing messages* failed with `Complete or correct: visitValue, meetingPoint`. The writer now names the missing details in plain words, disables Prepare until they exist, and its primary button **Complete event details →** opens the event with the first missing field focused. Saving the event re-renders the writer, so Prepare unlocks without a reload.
- **Told early, not late.** Profile shows "Invitations will also need: …" beside *Save & choose companies*, with an **Add now** button. It turns into "✓ Invitation details complete." Nothing is newly required to save or to choose companies.
- **No raw field keys or status codes.** Event validation messages use field names (`M.fieldLabel`) and carry `error.fields` for focusing; member status shows "Not prepared yet", "Draft · needs review" …; contact email status shows "Public email confirmed" instead of `public_confirmed`. Singular/plural counts fixed ("1 selected company").
- **Readable invitation dates.** Invitations say "10–12 October 2027" (single day: "10 October 2027") instead of `2027-10-10 – 2027-10-12`, and "will be at / will be exhibiting at {event} in {city}". `validateDraft` accepts the readable dates or, for drafts saved earlier, both ISO dates — existing approvals stay valid.
- **Archived events no longer block new ones.** With 10 saved events, saving a new one replaces the oldest archived event; only 10 live events block, with a message that says what to do.
- Writer emphasis: *Find or review decision-makers* is no longer styled as the primary action inside the writer; website analysis clears stale red field markers it fills.

## Written dates on fair websites (23 December 2026)

Measured on BAU Munich 2027 with the real page: the analysis suggested no dates and no city, and took the page slogan as the event name, because it accepted only an ISO date on a `Date:` line. It now also reads a written edition range in English ("January 11–15, 2027 in Munich", "31 January – 3 February 2027"), the city printed after it in the same heading, and the short name before a dash in the first heading when the page title only repeats the slogan. A range is suggested only when exactly one future range stands in a heading, or exactly one in the whole page; anything else stays for manual review. Labelled `Date:` and `City:` lines still win. Open from the same dry run: participant links can point to sub-sector lists, the participant search does not reach a directory on another host, and click-only directories return no rows.

## Participant links and one search per website (23 December 2026)

Measured on the whole home pages of BAU Munich and ISM Cologne, the way the app's own page reader returns them (navigation included): "exhibitor" in a link's words also names the pages written for exhibitors. Six of the eight saved links on ISM and three of six on BAU were stand booking, application, service or press pages, and each saved link then asked the same `site:` search again. The analysis now keeps a link when its words name participants or its address is an exhibitor list, directory or search, drops it when its words or address say it serves exhibitors (application, stand, services, press and similar), turns filtered or detail copies of one list into the plain list address, and puts lists by address first. Event research asks one search per website. Dates: numeric ranges ("31.01.-03.02.2027") are read, and a single day in running text is no longer taken as the edition (on ISM the page's only written date was a city tour "on 1 and 2 February 2027"). Still open: the event name on pages whose title is "Slogan | NAME", and the schema.org Event record some organisers publish, which the page reader drops with the scripts.

## Exhibitor lists that print each company's website (25 December 2026)

Measured on the real 2027 exhibitor list of a US trade show (185 companies on one page): LeadIntel read none of them. Three causes, each fixed:

- Only one organiser's directory address was recognised. `printedExhibitors` now reads any page that prints at least five companies, each with its own website; it knows no show, organiser or industry by name. `printedListPages` picks at most two such links from the event.
- The app's own page reader cuts a page at 60,000 characters, which ended this list at the letter R. A request marked `exhibitorList: true` is read directly, free, up to 300,000 characters. Every other page read keeps the old limit. The ordinary page route is asked only when the direct read shows no list.
- A company was kept only when its name equals its web address. On this list that holds for 71 of 179. The organiser prints name and website side by side, so that pair (`listedBy`, `listedName`) now counts as identity, only together with a page read on that same website. Fit, market, exclusions and sources are checked as before.

Result on the saved page: 179 of 185 read. The other six print the fair's own address as their website, so they are left out rather than guessed. The seller itself is left out, companies whose entry prints the event's country come first, then those sharing words with the wanted customer. A search still checks at most 20 exhibitors from the list; it does not claim the list is complete. A list drawn as a picture, a PDF floor plan or a script-only page is recorded as `event-exhibitor-list` in the provider fallbacks and the ordinary event searches carry on.

## A show as a message series (25 December 2026)

Campaign Studio already sends a series: up to 11 messages, a wait in working days, and it stops when the person replies. What it could not do was say something different to each person, so a show invitation could not name the buyer's own project. A recipient list may now carry up to eight columns of its own (`project`, `project site`), used in a message as `{{project}}` and shown under the person. If one person lacks a fact the message uses, review stops and names the person and the fact; nothing is approved or sent with a gap.

A show takes two campaigns, not one: the invitation with its reminder, and after the show a separate follow-up only for people who were really spoken to, with columns for what they said and what was promised. A single series would write "thank you for stopping by" to people who never came. The wait counts working days from the actual send, so choose the start date and wait to land the reminder in the week before the show.
