# Workspace save failures and page stalls — 20 October 2026

## Failure and cause

The authenticated LKAB workspace previously stopped on a conflict at `discovery.selectedProspects[company-lkab-com].buyerDiscovery.coverageFollowUp.checkedAt`. This is the time of a coverage search, not an email verification result. Two tabs advancing that clock should not prevent unrelated buyer evidence from saving. Competing research results, buyer identities, contact evidence, recipients and business fields must still require review.

The bridge and persistence boundary both prepared the same transfer payload. The second preparation ran inside the HTTP deadline. Snapshot compression also ran synchronously on the page. A local synthetic research workspace of 4,046,038 expanded bytes took about 2,338 ms to pack one recovery snapshot. Existing large conflict recovery regression data takes several seconds to pack. Those synchronous operations can prevent controls and browser automation from responding during autosave.

The cross-tab save lock had no acquisition deadline. A suspended or stalled tab could leave another tab waiting after the visible save operation had timed out.

## Repair

- Merge only valid coverage follow-up clocks by the later value. Other coverage fields and all contact/source confirmation records retain their existing conflict gates.
- Prepare transfer data once, before starting the bridge HTTP deadline. Keep internal preparation flags and the original local baseline out of the network request.
- Run transfer, large snapshot and conflict recovery packing in a same-origin worker using the established bounded codec. Keep the synchronous fallback for environments without Worker support. Encoding errors or the 30-second encoding deadline preserve working data and the previous acknowledged baseline; a subsequent attempt creates a fresh worker.
- Reuse the decoded snapshot after its durable write instead of immediately decoding the saved compressed copy on the page.
- Bound cross-tab lock acquisition to 15 seconds. An expired wait produces a retryable result and releases its place in the local save queue without writing or stealing the other tab's lock.
- Capture the local baseline before asynchronous preparation. Edits made during preparation or snapshot commit remain unsaved. Recheck the workspace before sending or installing a background snapshot, and recheck live local data after preparing a conflict recovery backup.
- Preserve both sides before applying a merge; await backup durability before replacement or reload.

## Verification and limits

Regression tests cover the observed timestamp conflict, genuine evidence conflicts, a single preparation per save, real worker save/reopen with exact research and message wording, a hung encoding job and safe retry, edits during preparation and commit, workspace switching during encoding, and a stalled cross-tab lock followed by a successful save. All customer tests, syntax checks, the static build, exact-SHA CI and the mandatory production proof are release gates.

Authenticated customer acceptance is separate from these checks. During this repair the Browser connector returned: “Browser access requires the originating browser context.” The signed-in workspace save/reload remains unverified until that connection is available. No customer workspace was reset and no research credits or outreach actions were used for this repair.

## Prevention

CPU-heavy persistence work must not run in the page's save loop. A network deadline must measure transport rather than duplicate encoding. Every asynchronous save boundary must retain the local representation that produced the acknowledged payload, and must revalidate workspace ownership before installing its result. A progress or coverage clock is not authorization to merge contact verification evidence.

## 17 December 2026 — who owns a delayed save and where time went

The earlier fixes removed redundant packing and preserved slow browser acknowledgements. In the 30a35ae review a different defect appeared in the controlled bridge. Switching the user with the same workspace ID before a queued save could allow the old intent to read the new state. Switching after the PUT could publish the old acknowledgement into the new context. These are isolated race reproductions. No production cross-account write was observed.

Check owner, user and account at queue entry, after preparation, around transmission and after the acknowledgement. Do not retry a rejected patch as a full write under changed ownership. Keep the existing revision reconciliation and late-edit guards. Tests in workspace-sync-recovery cover both transitions.

The 422 fallback used to attribute the full retry to the rejected patch. LeadIntelWorkspacePatchState.last now reports byte counts for both attempts and the final request, plus queue, pack, preparation, network and local acknowledgement/archive times for one request cycle. It holds no customer text, addresses, tokens or IDs. Timings are local to the tab, not uploaded. The 81-second observation has no matching timing trace yet. Recheck a large save with concurrent tabs and compare the phase values before deciding whether to change any deadlines.

Full-suite correction on 17 December. An unsent queued save can return saved=false. A dispatched PUT may already have committed, so a change of account must reject with account_context_changed and leave the new account untouched. The retention integration suite identified this distinction. Isolated capacity fixtures now provide the owner check and queue timestamp required by the internal function. No capacity assertion changed.
