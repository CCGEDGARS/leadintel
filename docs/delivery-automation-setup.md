# Delivery permissions and recovery

## Server controls

The repository configures `AUTOMATIC_GMAIL_DELIVERY_MODE=manual_only` and `APPROVED_WORKFLOW_DELIVERY_MODE=enabled`. Deployed settings require independent verification. A stored automatic preference, approved script or successful preview alone never authorizes delivery.

| Path | Required permission when the global stop is clear |
| --- | --- |
| Manual Gmail or Microsoft | A workspace owner or sales member explicitly submits the send request. Recheck session, mailbox, reviewed source, CRM identity, opt-outs, reservations and any campaign lease. Neither automatic flag is required. |
| Ordinary Gmail queue, including campaign queue | General Gmail mode enabled, workspace automation enabled, owner approval, current source or campaign authorization, confirmed address, eligible time and capacity. |
| Approved workflow or saved flow queue | Either server mode enabled, plus the same workspace delivery controls and a completed run with valid approvals for the same workspace and revision. Manual-only general Gmail still permits this path when workflow delivery is enabled. |
| Supervised Gmail conversation | Workflow mode enabled, owner-approved plan, original conversation, current policy, thread, identity and workflow where linked. No general Gmail activation required. |
| Monitoring | General Gmail mode enabled, approved monitoring message, eligible workspace, current monitored source and recipient. |
| Gmail test | Explicit confirmation by an owner or sales member. A single scheduled test follow-up additionally requires the owner, a separate non-prospect inbox and an intact unanswered thread. Neither automatic flag is required. |
| Access invitation | Authorized administrator, pending invitation and connected matching Gmail account. The stop leaves the invitation available as a draft. |

A workspace emergency stop blocks automatic outreach, monitoring and supervised follow-ups. Activating or resuming a flow cannot clear it. It is separate from the server stop. Disabling both automatic modes can cancel pending outreach under the existing scheduler rules.

## Stop all outbound mail

Set the Worker secret `OUTBOUND_EMAIL_STOP` to `1` for the target environment. Any defined value except the exact string `off` blocks outbound submissions. The default is unset. No secret value is needed in source control. Verify that the new Worker version is serving before relying on the change. Already-running invocations can retain older bindings. A provider submission already made cannot be recalled.

The stop blocks new dispatch, new automatic queue requests and workflow activation. It preserves pending jobs. Receipt reconciliation and inbound processing may continue. After checking pending recipients, approvals, schedules, suppressions and outstanding receipts, remove the secret or set it to `off` to resume normal eligibility. Due work may run on the next tick. Clearing this stop grants no additional permission.

## Approval and recovery

Enqueue records a SHA-256 digest in the same transaction as the sequence and initial job. It covers the sender connection, workspace, owner, workflow revision, recipient identity, approval time, exact text and HTML, follow-up content and initial delivery key. The digest is checked after claim and again before submission. A reconnect or replaced credential can require new approval.

Unsent legacy jobs without the new receipt are held for review. In Delivery, review the recipient and use **Cancel future steps** for known unsent work before approving a replacement. Never backfill approval from a queued message. Check the original mailbox first for uncertain submissions. Preserve accepted history. A receipt can be reconciled without a second send.

Automatic follow-ups recheck all prior accepted threads, bounded to ten earlier steps and one ten-second read budget. A detected reply stops the sequence and an opt-out also suppresses the address. An unreadable or missing original blocks that attempt. Existing temporary pre-submission retries remain bounded. A reply received after the final check can still race provider submission.

No schema migration is required. Before reverting to older code, stop scheduled workers and isolate provider submission independently. Older code ignores this secret and the new receipts. Reconcile held jobs before restoring delivery.

## Workspace limits

The workspace owner can save an automatic daily email limit under Setup → Brand & Email Identity. Presets are 5, 10, and 20; Custom accepts 1–500. New workspaces default to 5. The backend enforces the same 1–500 range for workspace and mailbox limits. The detailed Manual/Automatic mode, working days, timezone, send window, follow-ups, pause, and emergency stop remain in Delivery.

Each workspace currently has one connected Gmail account. The send window and minimum delay can reduce throughput below the configured ceiling. A meeting request is a classified reply. Confirm a booking separately.
