# Scout for Companies and Website Scan · 21 December 2026

## Decision and scope

The owner requested all-workspace availability and Step 2 website scans. The previous deployment restricted discovery to a single workspace. Step 2 did not check publisher evidence with Scout, could accept sign-in text as company content and could miss linked production pages. This change supersedes the rollout scope in scout-local-gate.md.

* Step 4 uses the existing local planner only for supported market and profile combinations. Unsupported briefs and assistant tasks retain ordinary routing. An ordinary list already in progress is not restarted. Explicit all-workspace eligibility replaces the single ID in the deployment configuration. It does not grant workspace access. Keep the existing per-workspace OpenAI index, bounded Firecrawl recovery, free-only policy, list limits and holds for unknown spend. Without a supported connection Scout cannot supply search results. The owner comparison and its limits remain separate.
* Step 2 uses the URL the user entered. It does not spend an index call to rediscover it. Public HTTPS publisher reads use Scout capture checks, then existing grounded identity checks and quote validation. Known indexes and HTTP pages retain the existing scanner. Only verified companies can start a company brief. Standard page reads and the separate ownership query keep their existing permissions. Scout can fill unused slots with public operations or locations pages using only direct reads. The cap remains three additional pages. The supplied-page listing is distinct from its company brief.
* A successful Scout read is identified in the scan notice. The signed-in response includes the primary reader and Firecrawl fallback counts if applicable. Saved single-company briefs keep the publisher check and reader receipts. Saving a scan is still explicit. Find buyers remains a separate action. No change to paid enrichment or delivery.

## Checks and rollback

Use the repository's Node test runner with the WASM loader and Chromium for the Scout suite, website-company-brief, website-contact-journey and website-ranked-buyers. Check isolation using sales and owner roles, duplicate scan IDs, lost membership, free-only use, denied pages, fallback recovery, save/reopen and the downstream buyer. The controlled providers establish routing and retention only. No paid hosted comparison was run.

No migration. Set SCOUT_WEBSITE_SCAN to off to disable only the website addition. To restore the original pilot remove SCOUT_DISCOVERY_AUDIENCE, restore SCOUT_DISCOVERY_WORKSPACE to edgars-latvia and disable the website switch. Never set both audience and single ID. SCOUT_DISCOVERY_MODE off disables both. Redeploy through the normal release process. Existing recovery records and billing holds stay intact. Complete in-flight Scout buyer work before narrowing scope or it may require a new ordinary search.
