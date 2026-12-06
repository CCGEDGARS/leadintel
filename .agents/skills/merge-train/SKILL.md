---
name: merge-train
description: Safe procedure for merging one PR or a train of stacked PRs to main in this repository — approval gates, conflict handling, post-merge verification. Use for every merge.
---

# Merge train

Use this skill every time one or more PRs are merged to main. Every rule below was paid for by a real incident; the dates refer to `docs/project-state/` entries.

## Approval gate

1. Merging to main = production deploy. It needs the owner's **fresh, explicit approval** (normally the word "deploy") for the batch being merged. An approval covers the batch presented to the owner just before it — never an earlier batch, never future work.
2. Run the merge as **its own command** (`gh api -X PUT repos/CCGEDGARS/leadintel/pulls/<n>/merge -f merge_method=squash`), not inside a compound command. Compound commands containing a merge are refused by the environment.
3. `mergeable_state` is often a stale cache right after CI finishes. Retry the state read a few times before concluding a PR is blocked.

## Stacked branches: the -X ours incident (4 Dec 2026)

After the first squash-merge, every later branch in the stack conflicts with main.

- **Never resolve with `git merge -X ours origin/main`** (or `-X theirs`). On 4 Dec it silently dropped two hunks — a UI label another PR had edited on the same line, and a doc-tail section — and the loss was only found by grepping main afterwards.
- Resolve conflicts **manually**, hunk by hunk, keeping both sides' intended changes.
- **Commit before switching branches.** Uncommitted work was wiped the same day by `git checkout <branch> -- <files>` pointing at an unexpected ref. Commit first, always.

## After the train: verify main

4. When all PRs are merged, verify on `origin/main` that **every intended change is present** — grep for a distinctive string from each PR. A green merge is not proof the hunk survived conflict resolution.
5. Rapid trains cancel in-flight CI runs (Customer V2 CI twice, 4 Dec). A cancelled run is rerun with `gh api -X POST .../actions/runs/<id>/rerun`, not ignored.
6. Release-integrity runs for superseded intermediate SHAs end DEFERRED or BLOCKED_CI. That is normal in a train; only the final SHA's verdict matters.

## Parallel merges and deploy reruns: the 6 Dec incident

Two agents merging near-simultaneously queue independent Backend Deploy runs, and the slower deploy of an
**older** commit can finish last and overwrite production. Rules learned the hard way:

- Check the live `/api/health` SHA only **after the newest commit's own Backend Deploy run has completed**. A
  mismatch read mid-queue is not evidence of a failure; acting on it caused the incident.
- **A Backend Deploy run's listed `headSha` (API and UI) is not the SHA it deploys.** The deploy uses the SHA
  inside its stored `workflow_run` trigger event, and a rerun replays that stored event. On 6 Dec a rerun chosen
  by its listed `headSha` re-deployed the older commit over the newer one — and its own health-verify step
  "passed", because it verifies the event's SHA, not main's head.
- Before rerunning any Backend Deploy, open the run's logs and read the `BACKEND_RELEASE_SHA:` value in the
  "Deploy production Worker" step. Rerun only a run whose logs carry the intended SHA; otherwise trigger a fresh
  chain for main's head instead (dispatch Backend CI on main).
- After any parallel-merge window, end-state check: live `release_sha` equals `origin/main` head. Anything else
  is unproven, whatever the individual runs concluded.

## Production claim

7. Follow `.agents/skills/release-integrity/SKILL.md`. **PROVEN PRODUCTION** only when, for the exact final SHA: required CI succeeded, Backend Deploy succeeded, the live `/api/health` reports that `release_sha`, and the release-proof verdict is PROVEN. Anything less is LATEST CODE or LAST KNOWN WORKING, stated with the unresolved gate.
8. Report to the owner in at most 5 lines: what merged, the proven SHA, and anything still open.
