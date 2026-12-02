# LeadIntel Suggestions pilot

Approved Dec 2: reuse Ask LeadIntel and its existing badge; do not introduce a separate launcher. Separate Ask and Suggestions views; keep reminders and existing checks intact. Add persistent actionable cards for a small allow-list of operational signals. Only the opted-in account, which must be both platform admin and owner of the explicitly configured workspace, may see or update them. Default off. Do not fetch other workspaces or send customer notifications.

A card tracks one active incident per signal: impact and next step, Investigating, Fix in progress, Needs your input, Awaiting verification, Fixed. Reading is separate from resolving. Verified closure updates the same card and makes it unread once. A genuinely new incident can reopen it only after the transient signal cleared. App Dot owns operational follow-through outside the app; an authenticated operator can record that progress. Release proof and an affected-workflow recheck are required for an operator to record Fixed; this is not automated repair or automated proof generation.

Pilot acceptance: private route and badge, denial for unauthorized account and workspace, reload persistence, single closure notification, no batching with Step 4 changes.

## Enablement and support

The Worker must have both `SUGGESTIONS_PILOT_WORKSPACE_ID` and `SUGGESTIONS_PILOT_EMAIL` set through its environment, with the email already a platform admin and an owner of that exact workspace. No seed workspace, implicit admin access, or global backfill is used. Confirm the exact workspace and owner, apply the normal release proof gates, and then enable the two bindings through the existing Worker configuration process. Remove either binding to disable reads and collection without deleting evidence.

The hourly Worker job checks only two signals: a non-test run past its recorded deadline in the pilot workspace and a recent terminal failure of the scheduled copilot task. There is no model, paid provider call, or customer data written to a card. The worker does not infer a production fix merely because a signal disappears. An authorized operator checks release proof for the active SHA, verifies the affected workflow, and records the run ID and short note on the card. Do not copy customer records into that note. Posting independently as App Dot needs approved access to the authorized operator surface; no automation credentials are created by this release.
