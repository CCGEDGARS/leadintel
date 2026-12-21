# Scout local throttling and owner rollout

Follow-up to #1366. A local Firecrawl 429 permanently stopped search as quota or recovery reads as unknown spend. Both failures reproduced with the real local gate and simulated upstream responses.

Release only an explicitly unsent local refusal with a recorded request ID and zero estimated and no positive reported credits. Save the last refusal separately, checkpoint the restored allowance and return a retryable 429. Keep upstream quota, ambiguous billing and existing holds intact. Regression coverage in backend/test/scout-discovery.test.mjs checks resumed work and quota protection.

The owner authorized Scout first for edgars-latvia only, with OpenAI as index and Firecrawl as fallback. No new paid benchmark. Other workspaces continue ordinary discovery. To roll back, set SCOUT_DISCOVERY_MODE to off and redeploy through the release workflow. No data migration.
