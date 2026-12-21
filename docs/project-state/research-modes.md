# Research modes

A workspace owner selects Economy, Balanced or Deep Research. New ordinary company lists snapshot the saved choice. Active lists and task-specific authorizations stay independent. The market report picker recommends the matching depth and still requires an explicit selection. Provider roles, credentials, Scout eligibility and fallback order remain unchanged pending the live comparison.

- Economy defaults to a $1 reasoning checkpoint and 12 operations per target, bounded to 20–5000 operations. Explicit operation limits take precedence.
- Balanced preserves the existing run-to-target behavior and $5 checkpoint.
- Deep Research asks for two distinct company pages with different text. This can reduce accepted results. It starts at $5.
- Advanced settings can override the first checkpoint from $1 to $5 and pause Perplexity or Firecrawl for new lists. Free-only remains independent. Further $5 increments require approval. Reasoning estimates exclude separate provider charges. Unknown usage stays unknown.

The previous fixed $5 guidance could misstate a list's initial checkpoint. The preview uses the workspace plan and its revision participates in the criteria fingerprint. Stale edits require reopening settings. Tests cover saved preferences, retained assignments, source pauses, duplicate evidence, spend terms and report recommendations.

Controlled Chromium journey with a local authenticated workspace and migrated database saved Economy, a $2 override and a Firecrawl pause. All three survived reload. No external provider calls. No live performance or savings claims. Screenshots in research-modes show the earlier panel, reloaded selection and mobile advanced view.

Apply migration 0100 before the worker and customer UI. Existing rows default to Balanced. Roll back the UI and worker together leaving the nullable column in place. Pause any in-progress new-mode jobs before rollback because older code cannot enforce those preferences. Verify production save, reopen and list preview before paid use.
