# Skills in the Content Library

The December 17 product decision replaces the October book-first creation path in the Content Library. A workspace owner can import SKILL.md, paste instructions or upload a ZIP containing SKILL.md and optional Markdown references. The creator converts source material outside LeadIntel. Company attachments are separate.

## Ownership and behavior

Workspace skills remain authoritative. Four versioned LeadIntel methods are separate from the 30 custom slots. No database migration or source deletion is required. Existing skills, their archived sources and exports remain accessible to their original workspace. The former book-processing endpoints remain for compatibility and in-flight work. The customer loader mounts only the skill manager. The library stores inert text, never executable code. A 512 KiB limit applies to both the upload and expanded documents. Text matching selects a bounded subset from long instructions. Excerpts do not establish factual evidence.

Activation is session-local and starts no generation. Up to three enabled revisions enter an explicit writing request. The assistant shows the original, proposed draft and rationale. Reviewers apply or discard before saving. Undo restores the previous draft and its provenance. Closing clears selection. Saving does not approve or send.

## Evidence and recovery

The original source-to-skill test exercised private object writes without the workspace accounting wrapper. The first import implementation used a package name outside its accepted pattern. The accounting regression now exercises the metered path on the migrated database and checks one reservation, duplicate reuse and release. Separate tests check the source-independent import path, interrupted writes, stale access, malformed archives, legacy skills and preview review. The Step 6 browser test uses controlled generation and object storage with real session validation, application routes and SQLite persistence. It captures the library, preview and mobile view for review.

Deploy the backend before the corresponding customer assets. Roll back the customer changes first. Keep support for reading imported Markdown packages on the backend whenever imports already exist. Earlier book-only readers expect generated modules. Disable new imports before a backend rollback and preserve all stored rows and objects. Check a representative authenticated workspace and the exact release before making any production claim.
