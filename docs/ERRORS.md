# Errors log

What broke, why, and how it was fixed. Newest first. Started 6 December 2026; older history is in git and `docs/audits/`.

## 2026-12-09 — Step 2 / Step 5 staff reader lost people, phones and emails on Danish contractor sites
- **Symptom:** replaying three real staff pages from Ercon's Denmark target list (vesti-olsen.dk, kajbech.dk, cphsteel.dk; read with Firecrawl on 9 Dec) through the shared reader: Kaj Bech's purchasing manager (*Indkøbsleder*) and estimators missing; "Direktion Anders Bech"-style people; 0 of 40 published phones kept; 0 of 30 published emails attached on two sites; titles like "[Projektleder \"; an empty website roster on all three, so Step 5 reported "No readable staff cards were found".
- **Causes (all in the shared code, so Step 2 and Step 5 both):** (1) a one-word department heading was joined with the next name line as a split name, even across a portrait; (2) the inventory's role words had no Nordic titles without an English role word (Indkøbsleder, Beregner, Tilbudsansvarlig, Konstruktør, Sjakbajs …); (3) `matchPublicBuyerDetails` read fewer card layouts than the inventory and, on re-reading the same page, erased the inventory's phone as "not attributed"; (4) the per-card email pass searched the raw page, where the name first appears in a portrait's alt text, bounded cards only by a list that was often empty, quoted "Send en mail til Morten" instead of the address, and accepted only first-name addresses, not initials; (5) the roster read only heading-pair layouts on staff paths, not contact pages; (6) Firecrawl writes `<br>` inside a link as a backslash line break, splitting one card link across lines; (7) the shortlist scored estimators 0 and ranked finance/marketing heads with project managers.
- **Fix:** each cause above in `customer/discovery-engine.js`, `backend/src/website-contact-staff.js` and `backend/src/website-management.js`. Regression: `backend/test/danish-staff-pages.test.mjs` on the three saved pages (fails 4/5 on the old code).
- **Replay result (before → after):** people 25/43 → 43/43, junk names 4 → 0, emails attached and confirmed 8/40 → 40/40, phones kept 0/28 → 28/28, roster 0/0/0 → 16/12/14, key buyers in the top 10: 13/18 → 18/18. Controlled replay only; a live Step 2 / Step 5 run is still needed.

## 2026-12-09 — An approved email and its follow-up could not be tested on a test inbox
- **Symptom:** the "finished" gate for Ercon (one approved email delivered to a test inbox, with follow-up working) could not be run. *Send test email* delivered a [TEST] copy, but no follow-up or reply-stop could follow it, and the real send path refused any test address.
- **Cause:** by design, real sends and supervised follow-ups need a CRM contact on the company's own domain with a confirmed address (`customer/contact-confirmation-policy.js` `accepted()`). The test send wrote only `gmail_test_messages`, which no follow-up logic reads.
- **Fix:** test inbox mode (see DECISIONS 2026-12-09). Regression: `backend/test/gmail-test-followup.test.mjs` (in-thread follow-up, reply stops it, held never retried, cancel, real `app.scheduled` per-minute wiring) and `customer/test/test-email-ui.test.js`.

## 2026-12-06 — Campaign delivery locked every Send after each send
- **Symptom:** in Delivery, after *Send this approved email now* (or *Queue*), the page said "Campaign delivery is in progress" and every other Send button was disabled until *Refresh delivery status*. Sending to several buyers one by one meant a refresh between each.
- **Cause:** `deliverCampaign` in `backend/src/email-campaigns.js` read the campaign for its answer *inside* the delivery lease, before the `finally` that releases it, so the answer always carried a live `deliveryRecovery`.
- **Fix:** the answer is read after the lease is released. Regression: backend test "a finished send or queue returns a campaign without a live delivery lease" (fails on the old code) and `backend/test/email-campaign-send-journey.test.mjs`.

## 2026-12-06 — No way to send a campaign to everyone at once
- **Symptom:** the only bulk action was *Queue this campaign's approved messages*. With automatic delivery off (the default) every message was "held" with "Automatic Gmail delivery is disabled", and the only alternative was clicking *Send* for each person (each blocked by the bug above).
- **Fix:** Delivery now has *Send all N approved emails now* (one request per person through the chosen mailbox, continues past a refused person and names who was not sent) next to per-person *Send now*. Queue stays for automatic delivery and explains when it is off. See `docs/email-campaign-sending.md`.

## 2026-12-06 — Core styles cannot be prepared in a campaign (open)
- **Symptom:** choosing *Professional/NLP/Friendly/Brutal Honesty* as the campaign template made every recipient "need attention" with "Prepare concise English fields before applying this template".
- **Cause:** those styles need AI-prepared fields per buyer (`message-editor.js`), and campaign preparation has no AI field step.
- **Now:** the error says what to do (write a campaign template, or write one by one in Messages) and the Buyers → campaign entry starts with a campaign template. **Still open:** per-buyer AI field preparation for campaigns (needs a working AI key and is governed by `docs/policies/core-template-ai-rules.md`).

## 2026-12-06 — Event invitations dead-ended in Messages
- **Symptom:** after saving an event with only name and dates and walking Companies → Buyers → Messages, *Prepare missing messages* failed with "Complete or correct: visitValue, meetingPoint". Nothing told the user earlier, the message used internal field keys, and the writer's primary button pointed to Buyers.
- **Cause:** Profile deliberately lets an event be saved and used for company choice before meeting details exist ("complete in Messages"), but the writer had no readiness check — the shared validator in `customer/event-campaigns.js` threw on the server during preparation, with raw keys.
- **Fix:** `invitationGaps()` + `fieldLabel()` in the event model; the writer (`customer/email-campaign-ui.js`) names the gaps, blocks Prepare and offers *Complete event details →*; Profile shows the same gaps beside the primary action. See `docs/event-campaign-workflow.md`, "End-to-end flow audit (6 December 2026)".

## 2026-12-09 — Step 4 runs paused long before the target or $5
- **Symptom:** a Companies list could stop with "Approve 3 more AI searches" or "used its 45-minute research window" while below target and far under $5.
- **Cause:** the 3 Dec whole-run caps applied the Ask-task three-search cap and 45-minute window to every list; the 4 Dec amendments removed the allowance and yield pauses but not these two. With a non-Perplexity main researcher `preferGrounded` makes every search an AI web search, so the cap hit after ~3 queries.
- **Fix:** `reserveGroundedSearch`/`settleGroundedSearch` charge AI web searches to the $5 ledger (model-aware worst case, settled to measured usage); the cap and window apply only to Ask tasks; legacy `search_budget` pauses resume plainly. Regression: `backend/test/company-list-stop-rules.test.mjs` (fails before the change), `company-list-caps.test.mjs` amended.
