-- Owner-only cross-workspace error log (platform administration).
-- Captures failures that previously vanished: uncaught route/webhook exceptions and
-- customer-state sync conflicts. Run/provider failures stay in their own tables and
-- audit_events; the owner view aggregates all of them.
-- No storage-metering triggers: platform telemetry never counts against a customer's quota.
-- Sanitised at write time: no API keys, no provider response bodies, no customer content.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS platform_errors (
  id TEXT PRIMARY KEY,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK(source IN ('http','webhook','scheduler','sync','client','other')),
  category TEXT NOT NULL,
  error_code TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  route TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  http_status INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS platform_errors_created_idx ON platform_errors(created_at DESC);
CREATE INDEX IF NOT EXISTS platform_errors_workspace_idx ON platform_errors(workspace_id,created_at DESC);
