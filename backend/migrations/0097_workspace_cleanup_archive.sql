-- "Check my workspace" (Ask LeadIntel): rows the user removes with one click are
-- copied here first and can be restored for 30 days. Not counted against
-- workspace storage (no storage trigger); purged by the hourly retention job.
CREATE TABLE IF NOT EXISTS workspace_cleanup_archive(
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  row_json TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  archived_by TEXT NOT NULL DEFAULT '',
  archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  restored_at TEXT
);
CREATE INDEX IF NOT EXISTS workspace_cleanup_archive_ws ON workspace_cleanup_archive(workspace_id,archived_at);
