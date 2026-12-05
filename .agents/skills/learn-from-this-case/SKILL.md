---
name: learn-from-this-case
description: The mandatory procedure when a previously fixed outcome fails again, new evidence contradicts a completion claim, or the owner says "Learn from this case". Turns recurring failures into recorded, regression-protected lessons.
---

# Learn from this case

This is the executable form of the recurring-failure reset in `AGENTS.md`. Apply it when the owner uses the phrase, when a previously fixed outcome fails again, or when new evidence contradicts a completion claim. The goal is a changed execution, not another explanation.

## Procedure

1. **Name the exact case.** State the user action and the expected result in one sentence. Search `docs/project-state/`, commits and tests for the closest previous case by action and symptom. Cite it and say precisely what its fix and its test established.
2. **Find the divergence.** Compare the earlier evidence with the new report. Identify the first point where results diverge. Run the **cheapest check that distinguishes the candidate explanations** before writing any fix:
   - Suspected regression vs. environment? Run the failing test on an old ref (`git stash` / `git worktree` an earlier SHA). If it fails there too, it is not your change. (Root-caused the jsdom-absence and the "undefined !== 440" flake this way, 4–5 Dec 2026.)
   - Suspected broken PR in a train? Bisect across the merged PRs, not inside one.
3. **Explain the escape.** Say how the earlier test passed while the user still saw the failure (wrong entry point, fixture too kind, race, environment). Exercise the missed condition **through the normal entry point** — for background research that means the real HTTP wake and `app.scheduled` wrapper, not a direct worker call. Add a regression test that would have caught it.
4. **Amend the note, don't write a new one.** Update the existing `docs/project-state/` entry for that workflow with a dated section: the prior case, the new evidence, the corrected conclusion, the regression protection, and any outcome still open with the evidence needed to close it. One running note per workflow; a correction amends, never contradicts silently.
5. **Report what changes next time.** Tell the owner, in plain words, what will happen differently on the next attempt — and label the evidence: fixtures, deployed build, or actual customer run. Carry unresolved outcomes forward explicitly.

## Standing distinctions (do not blur)

- A passing test count proves implementation state; it never proves a customer outcome. Report them separately.
- Observations, controlled reproductions, hypotheses and unavailable evidence are four different things; label which one each claim is.
- A screenshot's error caption is a symptom, not the complete cause.
- Test suites run **sequentially**; a sudden large change in failure count, credits, run time or benchmark score is verified before acting on it (working-speed rules 5–6).
- The committed test baseline (`backend/test-baseline.json` + `scripts/test-baseline-check.mjs`) is the failure reference: only **new** failures block; newly passing tests shrink the baseline.
