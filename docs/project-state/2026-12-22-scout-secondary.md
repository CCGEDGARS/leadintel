# Ercon Germany · secondary index and Apollo People Search

The [protected staging run](https://leadintel-scout-staging-l8wq30pl9-ccgedgars-projects.vercel.app/report.json) missed the six-company target. Same ten fixtures, seller offer, requested roles and attribution standard as [the previous run](2026-12-21-scout-intelligence.md). Both passes reopened all ten authenticated fixture jobs in isolated SQLite with identity and evidence intact. All required review. No production change.

| Measure | Previous hosted | Connector-assisted |
| --- | --- | --- |
| Employers with published named roles | 2 | 2 |
| Published names / direct channels | 3 / 0 | 3 / 0 |
| Shared purchasing addresses | 13 | 13 |
| Additional companies with review profiles in staging | 0 | 2 |
| First pass seconds | 31.438 | 31.458 |
| Repeat seconds | 9.405 | 10.638 |
| Paid credits | 0 | 0 |

Züblin retained one purchasing contact. Osterholt retained purchasing and production contacts. Employer-published functions do not prove budget authority. Two previously separate XING leads for Schreiber and LG now render in the staging review. Apollo returned one masked result for each of those same employers. Do not equate role similarity with a confirmed identity. The remaining six companies yielded no qualifying named records through either source. Both covered employers skipped fallback. Repeat did not purchase or refetch Apollo results.

## What ran

- Live public employer sources and existing public feeds made 89 network attempts across both passes including ten TED searches. The primary web index cooldown remained active. Sixteen profile queries ran through the independent search connector. An additional eight site checks and eight broader searches were diagnostic only.
- The connected [Apollo People Search](https://docs.apollo.io/reference/people-api-search) ran eight times with corrected filters in 11.664 seconds. A separate earlier batch of eight used different filters and was rejected. The search connector batch took 4.064 seconds including site diagnostics. These provider times are outside the hosted timings. No end-to-end live latency estimate. No contact enrichment, Firecrawl, AI provider key calls or delivery. Hosting cost unknown.
- The user chose connector-assisted staging. Provider responses were captured before the run. The server-side test fixture provides exact-match offline responses to the workspace adapter with a synthetic credential and both reveals disabled. Both passes consumed the same eight Apollo responses and 16 profile query results. There is no permanent Apollo credential or recurring index feed on staging. No contact source records are committed.

## Operation

Populate SCOUT_PROFILE_INDEX through the trusted indexProfiles importer using the original retrieval timestamp and a KV-compatible store. Supply only authorized public professional records. Keys partition workspace, market, company, domain and query. Entries expire after 15 minutes. A private SCOUT_FREE_PROFILE_SOURCE binding can answer missing queries through searchFreeProfiles with query, limit and maxCredits zero. Only bind an independently verified unmetered source that enforces the limit. The binding is optional and was tested with controlled inputs only. The reader rejects missing, stale, malformed or differently scoped responses. It retains the existing cancellation and job receipts. Index timestamps indicate retrieval time, not employment freshness.

Run the Scout buyer intelligence suite for scope, expiry, blocked primary, stalled retrieval, response matching and forbidden endpoints. Revert this commit and remove optional bindings for rollback. No database migration. Keep in draft pending independent coverage gains and persistent provider verification.
