-- Workspace state saved as content-addressed pieces (leadintel-workspace-pieces-v1).
-- Pieces reuse workspace_payload_records (snapshot_id = 'p' || sha256), so the
-- storage meter, immutability and cascade rules already apply to them.

-- The stored copy a workspace had before its first piece save. Kept 7 days as
-- a verified-rollback point; its chunks stay referenced (see payloadRecordCleanup).
CREATE TABLE IF NOT EXISTS workspace_record_backups(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 payload_json TEXT NOT NULL,
 reason TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS workspace_record_backups_workspace_idx ON workspace_record_backups(workspace_id,created_at);

-- Saved workflow versions protect their records whether they hold one snapshot
-- (records-v1) or a list of pieces (pieces-v1).
DROP TRIGGER IF EXISTS saved_workflow_payload_protection;
CREATE TRIGGER saved_workflow_payload_protection BEFORE DELETE ON workspace_payload_records
WHEN EXISTS(SELECT 1 FROM workspaces WHERE id=OLD.workspace_id) AND (
 EXISTS(SELECT 1 FROM saved_flow_versions v WHERE v.workspace_id=OLD.workspace_id AND json_extract(v.payload_json,'$.format')='leadintel-workspace-records-v1' AND json_extract(v.payload_json,'$.snapshot')=OLD.snapshot_id)
 OR EXISTS(SELECT 1 FROM saved_flow_versions v, json_each(v.payload_json,'$.refs') j WHERE v.workspace_id=OLD.workspace_id AND json_extract(v.payload_json,'$.format')='leadintel-workspace-pieces-v1' AND j.value=OLD.snapshot_id)
)
BEGIN SELECT RAISE(IGNORE); END;
