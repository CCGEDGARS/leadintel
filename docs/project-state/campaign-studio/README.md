# Campaign messages and Gmail scheduling

## Decisions for 21 December 2026

Edgars approved one central Step 6 library with AI previews and Step 2 campaign scheduling. A named template contains one email or an ordered sequence. Selecting a version copies the messages to a campaign draft. Revisions are immutable. Changes to a template cannot edit a reviewed campaign. Personal Step 6 email templates can be opened as copies. Protected writing styles retain their original editor and approval conditions. The existing single-message campaign builder can load saved single-message versions.

The planner can start from Setup, Profile, Messages or Delivery without a research run. It accepts a workspace contact selection and an external list in the same campaign. External rows stay in the campaign snapshot. Matching CRM rows must use their current verified identity. The owner must explicitly confirm customer permission and approve delivery from the connected Gmail account. The assistant uses general writing mode with selected skills. A preview never changes a template or schedules mail.

A target counts emails, including follow-ups. A date override of zero skips that day. Due dates use the workspace time zone and working days. The scheduler checks the sending window, minimum spacing, available capacity and Gmail threads. It attempts at most one studio job per workspace per tick, with up to five workspaces per invocation. Targets are ceilings. They cannot guarantee delivery volumes or inbox placement.

The sender reserves capacity inside the database transaction before transport. The rolling 24-hour controls apply to LeadIntel submissions through the same address and to the workspace total. Each workspace sets its own ceiling. Rejected and uncertain reservations can temporarily reduce usable capacity. Outside mailbox traffic and provider-specific restrictions remain independent. Budget for those when setting the limits.

## Error and regression notes

- The earlier list builder required company research fields and CRM membership. This prevented a separate list of known customers. Tests exercise external-only and mixed lists, suppression, matching CRM records, account changes, and reload.
- Independent counters allowed competing paths to spend a final slot. The migration installs shared reservation triggers and seeds recent sends. Gmail, Microsoft and inbox tests share the workspace ceiling. Retrying a failed legacy Gmail row renews the reservation.
- Default conversation workflows could otherwise enroll a studio message again. The enrollment query excludes the studio transport IDs. A changed Gmail thread, missing original, reply, suppression or recorded meeting prevents another scheduled follow-up.
- Chromium focused newly rendered text areas without accepting input when their parent dialog was temporarily inert. Only the original form controls are locked during requests. The browser test checks field values, previews before applying, saves and reloads, combines two sources and checks both viewport sizes.
- Shared logs are being edited in other open PRs. These notes keep the decision and error entries together without overwriting those changes.

## Release and rollback

Apply migration 0099 before the backend and customer bundle. It adds workspace-owned records and triggers. No historical campaign content is rewritten. Validate the migrated database with sending disabled. Check authenticated Gmail permissions, test-inbox receipts, stop on reply and campaign counts before enabling real sending. Changing limits does not activate automatic sending.

To roll back, stop delivery and pause active campaigns. Reconcile sending and unknown rows against Gmail Sent. Restore the earlier application bundle and worker. Retain the new tables for recovery. The shared limit triggers continue protecting legacy sends until deliberately removed during a maintenance window. Keep outbound delivery disabled while removing those triggers or restoring a backup.

## Controlled UI evidence

The fixture uses synthetic recipients and simulated providers. Screenshots are from Chromium.

| View | Desktop | Mobile |
| --- | --- | --- |
| Original planner | [1440](before1440.png) | [390](before390.png) |
| Sequence editor | [1440](editor1440.png) | [390](editor390.png) |
| Mixed audience | [1440](audience1440.png) | [390](audience390.png) |
| Approval | [1440](review1440.png) | [390](review390.png) |
