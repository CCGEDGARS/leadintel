# Email campaigns: send to all saved buyers, or one by one

Owner request (6 December 2026): "the user has the list of buyers and simply needs to send a tailored message to all of them and each individually."

## The flow

1. **Buyers (Step 5).** Under the buyer list, *Email all N saved buyers at M companies → Write to all N buyers*. It opens (or reuses today's undelivered) campaign "Saved buyers · YYYY-MM-DD" with the selected companies and exactly the CRM contacts that match a saved buyer (by email, else by full name). Saved buyers not yet in CRM are counted and named in the status line.
2. **Messages (Step 6).** Write one template with `{{firstName}}`, `{{buyerCompany}}`, `{{role}}`, `{{sender}}`, `{{sellerCompany}}`. *Prepare tailored emails for all N recipients* saves the template and writes a separate email per person (no separate Save click). Open any person to edit, regenerate or *Approve this email*; *Approve all N drafts* needs the "I reviewed" box beside it.
3. **Delivery (Step 7).** A summary (ready · sent · queued · waiting for approval · missing email), then:
   - *Send all N approved emails now* from Gmail or Microsoft. One request per person, in order; a refused person does not stop the rest, and the status names who was not sent and why.
   - *Send now* on each person's row. Rows show *Sent*, *Queued*, *Email needed* or *Approve in Messages first* when they cannot be sent.
   - *Queue for automatic delivery* uses the Delivery schedule and limits; when automatic delivery is off it says so and points to Send all.

Each send action asks once, naming the recipients and the mailbox. Nothing is sent by preparing or approving.

## Safety that did not change
Owner-only delivery; approved draft and reviewed context hash; confirmed work email; suppression list; per-person idempotency key (`campaign-<id>-<contact>-<approvedAt>`), so a person is never sent twice; an unconfirmed mailbox outcome blocks further sends from that mailbox until reviewed.

## Evidence
- `backend/test/email-campaign-send-journey.test.mjs`: real browser, real sessions/CRM, controlled Gmail. Buyers entry → writer → prepare → approve one, approve all → send one → send all → refresh; exactly 2 submissions, each with its own text.
- `customer/test/email-campaigns.test.js`: send-all continues past a refusal; buyer matching keeps unsaved contacts out; declined confirmations send nothing.
- `backend/test/email-campaigns.test.mjs`: delivery answers carry no live lease.
