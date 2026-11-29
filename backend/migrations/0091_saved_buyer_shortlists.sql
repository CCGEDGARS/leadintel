CREATE TABLE saved_buyer_shortlists (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX saved_buyer_shortlists_workspace ON saved_buyer_shortlists(workspace_id,created_at);
CREATE TRIGGER storage_shortlists_insert AFTER INSERT ON saved_buyer_shortlists BEGIN
 INSERT OR IGNORE INTO workspace_storage_accounts(workspace_id) VALUES(NEW.workspace_id);
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.body AS BLOB))+length(CAST(NEW.name AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.body AS BLOB))+length(CAST(NEW.name AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_shortlists_delete AFTER DELETE ON saved_buyer_shortlists BEGIN
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes-length(CAST(OLD.body AS BLOB))-length(CAST(OLD.name AS BLOB)) WHERE workspace_id=OLD.workspace_id;
END;
