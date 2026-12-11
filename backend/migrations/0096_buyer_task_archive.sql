-- Recoverable copy of Find buyers page/search bodies trimmed from replaced runs.
-- Not counted against workspace storage (no storage trigger); rows older than
-- 30 days are purged by the same hourly retention job.
CREATE TABLE IF NOT EXISTS buyer_research_task_archive(
  job_id TEXT NOT NULL,
  task_key TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  result_json TEXT NOT NULL,
  archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(job_id,task_key)
);
CREATE INDEX IF NOT EXISTS buyer_research_task_archive_age ON buyer_research_task_archive(archived_at);
