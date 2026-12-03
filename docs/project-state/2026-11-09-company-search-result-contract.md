# Company-search results and continuation contract

Owner report: the Companies page displayed 25 identified companies, nine websites checked, two "qualified" cards (81 and 69), and 22 awaiting review after a request for five. The page called a three-pass stop an exhausted research budget.

Confirmed causes reproduced against the real browser runner:

- The manual evidence-check result `eligible` was displayed as "qualified", although it intentionally retains checked companies at every fit score. Automatic readiness uses separate evidence gates and an 80-point minimum.
- Automatic broadening reopened general searches before the saved evidence-review queue. A controlled test with a known unfinished domain confirmed the first paid query was a new market search.
- The UI used `autonomousDiscovery.exhausted` to claim the call budget was spent. That flag also covered the independent search-pass limit.

The exact private run's provider receipts were unavailable: automatic approval review rejected detailed workspace export through the remote browser. Nine checks, three passes and a shortfall do not establish a particular failed provider, actual credit use, or a Denmark-wide lack of prospects. A US page in the screenshot does not by itself prove that all saved country-attribution evidence is invalid. Preserve the existing target-market evidence gate; do not repair the count by relaxing it or inventing a purchasing need.

Required behavior:

1. Keep checked companies, strong fit (80+), automatic readiness, purchasing application and confirmed buying intent separate. A manual result below 80 remains available and is visibly marked for manual review.
2. If the checked-company target is unmet, process saved unfinished companies before purchasing new broad discovery. Reuse the original request budget and scope/cancellation guards. Attempt each queued domain at most once per automatic request. Use the existing scoped review queue's persisted attempt order so later requests give untouched companies their turn before retrying stalled checks; do not introduce a competing queue owner.
3. Preserve successful queued checks through subsequent searches, partial batches, save/reload and downstream selection. Never overwrite saved buyers or CRM data merely to improve the list.
4. Report measured call exhaustion, insufficient allowance for another bounded check, pass limit, provider failure, cancellation and a reached target separately. A stopped shortfall is not a full-success progress bar. Do not imply that a target guarantees sufficient qualified prospects.
5. Guard the contract with executable tests: queue-before-market ordering, shared call cap, queued success without another market wave, mixed 81/69 score rendering, genuine versus false exhaustion, and authenticated persisted browser reload. Source-marker checks alone do not prove this contract.

Acceptance must record code checks, exact-release proof and authenticated UI evidence separately. Use controlled provider fixtures for regression work. Do not spend another paid research run solely to repeat deterministic tests or export private workspace detail to prove a label change.

## 10 November acquisition amendment

See `2026-11-10-company-research-yield-audit.md`. Normal discovery now explicitly targets strong-fit (80+) companies; lower-score checked results still remain available for manual selection. Deliberate saved-target rechecks and campaign checks retain their checked-company completion semantics. Keep the goal and its actual count in the page and journey model consistent. Use fresh saved operating evidence before another web request, country/operations queries for static gaps, small complete acquisition/fit batches and a request-scoped deduplicated operation ledger. Earlier runs without receipts display aggregate totals only. Whole-request spending must be compared with whole-request counters, never the last-pass website count.

## 2 December · Company-fit model response boundary

The retained previous dashboard could take a sourced 85/100 assessment labelled `Competitor` and store it as a buyer. Uppercase or padded `Insufficient` evidence could instead trigger provider retries even though the provider answered. The original November classification PR did not reach main; its fixture assertions for old score grouping do not describe the current screen.

Normalize stated relationship and evidence status before interpreting fit or exact first-party evidence. A stated unknown relationship fails validation rather than falling back to buyer. A genuinely omitted relationship keeps the established compatibility fallback. Comparable identifier formats can only select supplied offers, sources and quote choices. Preserve project checks, questions, evidence provenance, current score ordering, old saved records and manual/automatic qualification boundaries. This does not reclassify historical rows whose raw model answer was never retained, change the newer background list algorithm or alter research budgets.

Regression: `customer/test/company-fit-classification.test.js` covers the model response, saved round trip, score ordering, and evidence-review outcome without retry. A bounded post-change provider benchmark and authenticated customer shortlist acceptance remain separate from fixture and release proof.

## 3 December (21:10) · Owner ruling: employee counts and turnover are reference, never a rule

A company whose other criteria match is kept when a figure is missing, unpublished or outside the stated preference; the note stays on the result as reference. Already true in the register layer (TargetCriteria reports sizes, never excludes). Now enforced at the review gate too: a size-only review gap no longer holds or rejects a company (`sizeReferenceReview` in `customer/company-lists.js`), and the shared prompt instruction says so outright. Mixed gaps keep their non-size parts and still hold the company. Codex's #1054 ranks by these preferences; this ruling settles the enforcement side and #1054 remains the ranking follow-up after rebase.
