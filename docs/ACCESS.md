# Access: what engineers and agents can reach

Written 8 December 2026 (operating manual §10, step 3). Update it when access changes.

| Area | Who can reach it | How | Gap |
|---|---|---|---|
| Repository and pull requests | Agents and Edgars | GitHub (`CCGEDGARS/leadintel`) | none |
| GitHub Actions runs and logs | Agents and Edgars | Actions tab, `gh api` | none |
| Production release proof | Agents | Release Integrity workflow logs | the `workers.dev` host is blocked from the agents' cloud proxy, so agents read proof from workflow logs, not by calling the API |
| Production runtime logs | Edgars (Cloudflare dashboard) | Workers & Pages → `leadintel-api` → Logs (Workers Logs, enabled in `backend/wrangler.toml` `[observability]`) | agents cannot read them directly; ask Edgars for a filtered export or a screenshot |
| Scheduled-task health and stuck sends | Everyone with repo access | **Production Watch** workflow (every 30 min) and its issue | see below |
| Production database (D1 `leadintel`) | CI only, with the deploy token | `wrangler d1 execute --remote` in workflows | no interactive agent access, by design |
| AI provider keys (OpenAI, Anthropic, Gemini) | Each workspace's own keys | in-app Settings | **no capped test key for agents**: blocks the Denmark benchmark, CVR live check and per-buyer AI field prep |
| Firecrawl, Perplexity, Apollo, Treg | Each workspace's own keys | in-app Settings | no capped test keys for agents |
| Test inboxes for Delivery | Edgars | sender Gmail `edgars@ccgroup.lv`, test inbox `euntals@gmail.com` (9 Dec 2026), via *Send test email* → *Also send one test follow-up* | test inbox must differ from the sending Gmail and must not be in CRM. Real-mail run done 14 Dec 2026 on main 8460fb3: follow-up fired on time in the same thread (12:29/12:33 UTC), and a reply before the due time stopped the second follow-up (`stopped_reply`). |
| Test-only recipient lock | Edgars | `OUTBOUND_RECIPIENT_LOCK = "test_only"` + `OUTBOUND_TEST_RECIPIENTS = "euntals@gmail.com"` in `backend/wrangler.toml` (22 Dec 2026) | Campaign Studio, Radar, automatic sequences and approved follow-up plans may only send to the listed addresses. Only the exact value `off` lifts it, and only on purpose, by Edgars. Manual one-click Send and *Send test email* are not covered. |
| Automatic sending (test inbox only) | Edgars | `AUTOMATIC_GMAIL_DELIVERY_MODE = "enabled"` in `backend/wrangler.toml` (22 Dec 2026, decision card "Yes, test inbox only") | Lets Campaign Studio and Opportunity Radar send automatically so they can be proven on the test inbox. Every workspace's automatic policy stays off until its owner turns it on, and the recipient lock above still refuses every address except `OUTBOUND_TEST_RECIPIENTS`. A Studio job refused by the lock stays queued, so check `studio_jobs` before ever lifting the lock. Set back to `manual_only` after the proofs unless Edgars says otherwise. |

## Production watch

`.github/workflows/production-watch.yml` runs `scripts/production-watch.mjs` every 30 minutes. It reads two read-only aggregate queries from production D1:

- the scheduler receipts that `observeScheduledTask` writes for each scheduled task (task name, outcome, time; no workspace data), and
- counts of Gmail, Microsoft and automatic-queue sends stuck in `sending` for over 15 minutes.

When something needs attention the run fails and opens one issue titled *Production watch: scheduled work or sending needs attention* (GitHub emails the repository owner). Later failures do not add comments, so there is no email storm. The first healthy check closes the issue.

**Hourly in-Worker check (11 December 2026).** GitHub's scheduler was measured running this workflow only once or twice a day, not every 30 minutes. The Worker's hourly cron now runs the same evaluation itself (`backend/src/production-watch.js`, task `production_watch`). Each finding goes into the owner error log (`platform_errors`, category `production_watch`), at most once every 6 hours per finding, so it shows in the owner error dashboard and the daily supervisor summary. The GitHub workflow stays as the outside check, because only something outside the Worker can notice that the Worker's own cron triggers stopped (`scheduler_silent`).

What each finding means:

- **scheduler_silent:** nothing ran for over 10 minutes. The Worker's cron triggers stopped (deploy problem, account limit). Check Cloudflare → `leadintel-api` → Triggers.
- **task_stale:** one task stopped running while others still run. Usually a crash early in that task; read Workers Logs for the task's error.
- **task_missing:** one task wrote no receipt in 26 hours while others ran. It is no longer being called; check the scheduled handler in `backend/src/app.js` and Workers Logs.
- **task_not_finishing:** the task starts but never records an end. It hangs or is cut off (CPU/time limit); Workers Logs shows the invocation outcome.
- **task_failing / task_degraded:** the task runs but fails (all runs, or half of them). Workers Logs has the exception.
- **send_stuck:** an email is still marked `sending`. Do **not** retry it blindly: the provider may have accepted it. Check the mailbox's Sent folder, then Delivery.

## Owner error dashboard (10 December 2026)

Platform administrators (PLATFORM_ADMIN_EMAILS) see every recorded failure from every customer
workspace on the internal address `/admin/?errors` ("Errors across all workspaces"; hidden on the normal `/admin/` page since 26 Dec 2026, which links to it nowhere), served by `GET /api/access/errors`
(`?days=1|7|30`, `?workspace=<id>`, `?format=summary` for the daily supervisor report).
It aggregates the `platform_errors` table (uncaught route/webhook exceptions, customer-state
sync conflicts; written by `backend/src/owner-errors.js` `recordPlatformError`, 30-day/5000-row
retention, no storage metering) with the existing run tables (research_runs, buyer_research_jobs,
company_lists, outreach_automation_queue, market_monitoring_runs, enrichment, copilot) and the
provider audit events (key check failures, credit exhaustion, delivery unconfirmed) plus failed
scheduler receipts. Messages are sanitised on write and on read: no API keys, no provider bodies,
no mailbox addresses, no customer content. An unavailable source is named in the response,
never reported as error-free.

### Supervisor report token (10 December 2026)

`GET /api/access/errors` also accepts the header `X-Report-Token` when the Worker secret
`SUPERVISOR_REPORT_TOKEN` is set (minimum 32 characters; set it with
`cd backend && npx wrangler secret put SUPERVISOR_REPORT_TOKEN`). A valid token returns the
aggregated summary only — grouped counts, never the raw error list — read-only, for the daily
AI supervisor report. A wrong or missing token falls through to the normal platform-admin
session gate. Rotate by setting a new secret value.

### 17 December 2026 · Distinguishing errors and notices

The previous report counted HTTP 200 size and timing receipts and every buyer review as failed work. The suggested research retry was misleading. The admin view and supervisor summary now keep successful save warnings and review-only jobs in grouped `notices`. Explicit errors and failed jobs remain in `groups`. The workspace assistant continues to read the errors-only view. A review reason comes from an allowlist of final diagnostic codes. Missing detail means the cause is unknown. A review still requires inspection before anyone retries research.

A failed filter request clears the prior rows. An unavailable source prevents a clean result. No storage migration or retention change is required. Reverting the report and renderer restores the previous classification without changing any recorded event. Regression coverage lives in backend/test/owner-errors.test.mjs and customer/test/admin-errors.test.js.
