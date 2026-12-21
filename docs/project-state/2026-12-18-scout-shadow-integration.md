# Evidence Scout in Companies and Buyers

## Why another comparison is needed

The [earlier Scout work](https://github.com/CCGEDGARS/leadintel/pull/1363) exercised a known-company reader and a fixture path. A separate live comparison sent both first searches through a common Firecrawl adapter. The ordinary list kept one company and Scout kept none. Neither arm established a buyer. Changing the order of those saved results did not supply the missing independent publishers. The original known-company checks begin with a company and its domain. They cannot establish recall for an unseeded brief.

Repeat the comparison through **Build company list → save → reload → Find buyers**. Keep the two native selectors intact. Capture HTTP dispatches, durable list operations and provider events in the same isolated workspace. Join them with [the read-only comparator](../../scripts/scout-shadow/receipt-comparison.mjs). An unavailable alternate index, missing receipt, equal first successful indices, unresolved reservation, mixed setup or unverified one-use ledger prevents live comparability. Even a clean fixture pair proves routing only. Report a loss even when a later correction passes.

## Scope of the proposed opt-in

No deployment or credentials are part of this diff. The ordinary path remains the default. The operator must explicitly select an authorized workspace after release approval.

| Worker setting | Scope |
| --- | --- |
| `SCOUT_DISCOVERY_MODE` | Only `scout_first` opts in. Set `off` to roll back. |
| `SCOUT_DISCOVERY_WORKSPACE` | One exact workspace ID. A missing, different or wildcard value cannot opt in. |
| `SCOUT_DISCOVERY_INDEX` | `auto` orders the connected alternatives according to the existing researcher. `openai` or `perplexity` restricts the choice. An invalid value disables Scout. |
| `SCOUT_DISCOVERY_REVIEW_MODEL` | Leave unset for the existing reviewer. A separate, explicitly priced OpenAI final-review override would require its own scope. |

The initial comparison selects OpenAI search and the existing workspace reviewer. Keep Firecrawl connected for recovery and retain the ordinary researcher configuration for rollback. Use only separately capped staging accounts. Check actual model access, pricing, tool allowance and quota before a paid dispatch. Do not copy production keys, change provider defaults or install secrets as part of this change.

1. For a supported profile and market the first plan is local, unseeded and in the market language. Ordinary unsupported briefs and tasks retain the existing plan. Existing register checks can supply candidates. The first external search must be observed separately.
2. Use the connected search index. Social sites, directories, snippets and model summaries never establish qualification. Read accessible publisher pages directly, vary hosts and follow one evidence gap at a time. Respect access refusals. Preserve the exact quotation and source. An English reading aid is optional and cannot establish proof.
3. Keep the original country, identity, score and independent review requirements. Enforce named exclusions and contradictory own-production evidence at the application boundary. Keep partial matches. Use at most one Firecrawl recovery search for the remaining gap and at most one deferred extraction. Retain all provider receipts including failed attempts. A successful target requires zero recovery searches. The default ten-company request can accept ten distinct URLs from one scoped index response. A single Firecrawl recovery can request up to ten results, still in the same two-credit page, allowing for domains the provider might repeat. A larger list can therefore stop short. The ordinary OpenAI limit is unchanged.
4. A confirmed failed tool with recorded usage or a documented rejection may recover. When a timeout leaves billing uncertain, stop. Retain unconfirmed reservations across cancellation, reload and rollback. Reconcile them before any additional dispatch. Quota exhaustion also stops the run. Neither a rejected fallback nor an empty market response is evidence that the whole market was covered.
5. The signed-in Buyer handoff verifies the workspace, saved result, review, CRM identity, domain and market. Require evidence for the current role, employer and named work channel. Keep shared or ambiguous channels unconfirmed. Existing standalone Buyers research can use separate sources and has separate receipts. There is no authorization here for paid contact revelation or outreach.

[Native routing tests](../../backend/test/scout-discovery.test.mjs), [continuation tests](../../backend/test/scout-companies-continuation.test.mjs), [billing holds](../../backend/test/scout-billing-hold.test.mjs), [Buyer ownership](../../backend/test/scout-buyer-evidence.test.mjs) and [comparison checks](../../backend/test/scout-receipt-comparison.test.mjs) cover these boundaries. Check Chromium with a signed-in isolated SQL fixture and real scheduled continuation in addition to the test suites.

## Checks added after the first replay

Two simulated reviewers can agree while an excerpt lacks the fact the brief asks for. In particular, a postal address does not locate a production line. When the brief explicitly requires a local activity, both Scout prompts separate that question from the general operating market. [The role tests](../../backend/test/scout-project-buyer-role-replay.test.mjs) cover both prompts and the unchanged ordinary policy. A separate human review of the underlying pages is still required.

A partial list could use all of a small recovery window on the same company. The single [Firecrawl search](https://docs.firecrawl.dev/api-reference/endpoint/search) now asks the index to exclude social sites and the public hosts this list already read and retained. An ignored filter cannot bypass client deduplication. The simulated transfer showed a gain only when the provider applied the filter. The read budget and the number of searches stay bounded.

On a restored Scout row, check two distinct completed operations, the saved market and cutoff, and original publisher evidence before writing to CRM or starting Buyers. The [staff-card case](2026-11-30-website-decision-makers.md) covers repeated and conflicting cards. A broader saved dossier could also bring a directory claim back to the job without a current publisher read. [The two-researcher tests](../../backend/test/scout-buyer-dossier.test.mjs) separate the cache signatures and retain the review gap when the second search returns only out-of-scope URLs. A missing query or unused provider can still continue. Ordinary research and its cache signature stay unchanged.

A shared domain can contain two employers whose names end in the same words. The [Buyer check](../../backend/test/scout-buyer-evidence.test.mjs) compares full employer captions, preserves a past or future section through location subheadings and ignores duplicated role headings before a complete current card. The [source check](../../backend/test/scout-source-diversity.test.mjs) keeps known regional registries, directories and social profiles out of official proof. These are scoped protections. Independent review is still necessary for unrecognized sites.

## Learning and rollback

[The batch tool](../../scripts/scout-shadow/learning.mjs) runs offline on ten independently joined pairs. It records misses, contact conflicts, exclusions, repetition, unfilled targets, weak proof and wasted operations. Only the first seven can inform ordering. Score a proposal on separately sealed, unused examples, retain the previous tactic and record the sandbox rollback. No background job or promotion path is installed. A new approved release would be needed for any adoption. Never learn changes to evidence standards, budget, roles, permissions or sending.

To roll back the opt-in, set `SCOUT_DISCOVERY_MODE=off` through release control. Confirm the next list has no Scout activity and the same ordinary route, even for an empty, rejected, timed-out or quota-limited Firecrawl response. Allow already dispatched work to settle. Saved evidence and billing holds survive. Do not retry an uncertain request. For a release defect, use the authorized rollback of both components and prove the resulting SHA again.

## Open release gates

Require a separate live comparison with independent adjudication, completed official benchmarks and pipeline audit, an isolated preview of the exact reviewed diff, collision review with the open Companies and Buyers work, owner approval of that PR and release-control checks. Confirm the exact main SHA, required CI, release manifest, backend deployment and health, mandatory smokes and a PROVEN release artifact. Confirm the paid scope separately before a signed-in production smoke. Keep private captures, work contacts, benchmark answers and credentials outside the repository.
