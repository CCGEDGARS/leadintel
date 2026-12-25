-- Words of the front pages of kept and refused companies, and which unread sites look like the kept ones: one row per
-- workspace and country. It sets the reading order of a list and nothing else (src/company-site-kinds.js).
CREATE TABLE company_site_kinds (
 workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 market TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 row_json TEXT NOT NULL CHECK(json_valid(row_json)),
 PRIMARY KEY(workspace_id,market)
);
CREATE TRIGGER storage_company_site_kinds_insert AFTER INSERT ON company_site_kinds BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_site_kinds_update AFTER UPDATE OF row_json ON company_site_kinds BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_site_kinds_delete AFTER DELETE ON company_site_kinds BEGIN
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=OLD.workspace_id;
END;
