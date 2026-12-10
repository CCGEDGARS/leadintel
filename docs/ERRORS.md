# Errors log

What broke, why, and how it was fixed. Newest first. Started 6 December 2026; older history is in git and `docs/audits/`.

## 2026-12-10 — Find buyers looked dead during a workspace sync conflict
- **Symptom:** after a successful website scan, clicking *Find buyers* appeared to do nothing. The click actually ran website verification and saved companies to CRM, then stopped at the final step with "Resolve workspace synchronization before finding buyers" written only to the small status line at the top of the scan panel.
- **Cause:** `act('buyers')` in `customer/website-scanning-ui.js` only hit the sync-conflict gate inside `openWebsiteBuyers` (discovery-ui.js) after verification and CRM saves had already run, and the failure feedback was far from the button with no path to the resolution controls.
- **Fix:** the buyers action now checks `bridge().conflict`/`resolvingSync` before any work, writes an actionable message explaining what each resolution choice keeps ("Keep my local changes" keeps a local-only scan; "Use server version" can replace it, with a recovery copy), and opens the Workspace status drawer (which carries the *Use server version* / *Keep my local changes* buttons). Regression: "a workspace sync conflict blocks Find buyers up front with visible guidance and no spend" in `customer/test/website-scanning-ui.test.js`.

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
