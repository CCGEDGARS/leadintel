# Ercon Germany · three rounds · 21 December 2026

Same ten fixed companies and six role requests as the [previous run](https://leadintel-scout-staging-nff5241tg-ccgedgars-projects.vercel.app/report.json). Each protected staging fixture starts isolated and saves the list, runs authenticated buyer jobs against real sites, reopens the results and repeats with history. Times below are elapsed seconds for ten employers. Separate functional coverage includes German department labels. The historical title scorer was not rerun. No claim of independent authority verification or an unbiased holdout.

| Round | First / repeat | Employer reads | Employers with a named function | People | Department mailboxes |
| --- | --- | --- | --- | --- | --- |
| Prior | 19.095 / 11.147 | 23 / 11 | 1 | 1 | 0 |
| [1](https://leadintel-scout-staging-9fgwxg63x-ccgedgars-projects.vercel.app/report.json) | 21.587 / 5.908 | 23 / 9 | 1 | 1 | 0 |
| [2](https://leadintel-scout-staging-hrnih9ahl-ccgedgars-projects.vercel.app/report.json) | 20.823 / 6.194 | 23 / 9 | 2 | 3 | 0 |
| [3](https://leadintel-scout-staging-insdpdcxu-ccgedgars-projects.vercel.app/report.json) | 23.820 / 6.087 | 22 / 9 | 2 | 3 | 13 |

1. The prior 3 s limit lost both slow German reads. Allow up to 5.5 s on selected German routes within existing limits. The homepage took 3.923 s and contact redirect 4.885 s. The two visible functions still yielded zero because the parser ran too early.
2. Run the existing role parser after native fallback. [Osterholt](https://stahlbau-osterholt.de/kontakt-neu) retained Einkauf and Produktionsleitung on both passes. Züblin retained Zentraler Einkauf. No personal channels. Timing varied by publisher.
3. [Initial trial](https://leadintel-scout-staging-eu8pj8oe3-ccgedgars-projects.vercel.app/report.json) missed the [Züblin purchasing directory](https://www.zueblin.de/unternehmen/einkauf) because of an unrelated heading. Two isolated single-site checks confirmed the problem and correction. Bound archive checks to the section hierarchy. Skip a redundant native read after a successful contact HTML page. All 13 shared addresses rendered twice, including Direktion Stahlbau. None appeared as personal addresses in people or pool. The central contact overlaps the people list. Never add these counts. Final Osterholt duration was 11.179 s including processing. Its two direct reads took 4.907 and 5.188 s. Repeat timing benefits from reuse.

## Remaining gaps

Rohde failed both direct fetches. IMS had mixed employers and a missing contact endpoint. Holtkamp and LG were held for employer conflicts. Herrmann's contact page was held and included a form label. Schreiber, ENITEC and ISTA did not yield attributable target cards on accepted pages. Review search reported failures for all ten and no external matches. Treat this as incomplete discovery. Absence of a card is insufficient evidence of absence of a buyer.

All 60 measured jobs reopened with identity, people and review intact and all required review. No paid credits, contact enrichment, outreach or Firecrawl comparison. Infrastructure cost unknown. 112 backend tests, 143 customer tests and a narrow Chromium fixture before and after reload passed. No production or real customer acceptance. Revert this patch to restore previous behavior. Optional review rows require no schema change.
