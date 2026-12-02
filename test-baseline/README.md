# Test baseline

Known failing tests, by name, used by `node scripts/test-baseline.mjs` (AGENTS.md, working-speed rule 4).
The script runs the customer and backend suites one after the other and fails only on a test that is not listed here.
It also lists tests that now pass, so they can be removed.

Generated on 2 Dec 2026 from main at d6433f3, with `node scripts/test-baseline.mjs --update`. Results: customer 478 of 5,141 failing, backend 30 of 2,597.

Environment: no network installs. `jsdom` was missing, and `stripe` was replaced by an empty local stub. Tests that need `jsdom` therefore appear here as whole-file failures. Regenerate in a full environment to shrink the list.
