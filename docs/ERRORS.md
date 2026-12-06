# Errors log

What broke, why, and how it was fixed. Newest first. Started 6 December 2026; older history is in git and `docs/audits/`.

## 2026-12-06 — Event invitations dead-ended in Messages
- **Symptom:** after saving an event with only name and dates and walking Companies → Buyers → Messages, *Prepare missing messages* failed with "Complete or correct: visitValue, meetingPoint". Nothing told the user earlier, the message used internal field keys, and the writer's primary button pointed to Buyers.
- **Cause:** Profile deliberately lets an event be saved and used for company choice before meeting details exist ("complete in Messages"), but the writer had no readiness check — the shared validator in `customer/event-campaigns.js` threw on the server during preparation, with raw keys.
- **Fix:** `invitationGaps()` + `fieldLabel()` in the event model; the writer (`customer/email-campaign-ui.js`) names the gaps, blocks Prepare and offers *Complete event details →*; Profile shows the same gaps beside the primary action. See `docs/event-campaign-workflow.md`, "End-to-end flow audit (6 December 2026)".
