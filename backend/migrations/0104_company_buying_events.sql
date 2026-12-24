-- Dated public buying events (contract awards) found for the companies a workspace keeps in one country: one row per
-- workspace and country, replaced by the next check. Derived data: a new check rebuilds it.
-- Rollback is DROP TABLE company_buying_events (its three triggers go with it).
CREATE TABLE company_buying_events (
 workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 market TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 row_json TEXT NOT NULL CHECK(json_valid(row_json)),
 PRIMARY KEY(workspace_id,market)
);
CREATE TRIGGER storage_company_buying_events_insert AFTER INSERT ON company_buying_events BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_buying_events_update AFTER UPDATE OF row_json ON company_buying_events BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_buying_events_delete AFTER DELETE ON company_buying_events BEGIN
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=OLD.workspace_id;
END;
