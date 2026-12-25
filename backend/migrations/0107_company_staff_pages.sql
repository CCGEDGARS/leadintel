-- Staff and contact pages of kept companies, read before a buyer search asks for them. The pages stand packed in
-- row_json; "credits" is what Firecrawl charged for them, so that an owner's limit can be kept.
CREATE TABLE company_staff_pages (
 workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 domain TEXT NOT NULL,
 next_at TEXT NOT NULL,
 credits INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 row_json TEXT NOT NULL CHECK(json_valid(row_json)),
 PRIMARY KEY(workspace_id,domain)
);
CREATE TRIGGER storage_company_staff_pages_insert AFTER INSERT ON company_staff_pages BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_staff_pages_update AFTER UPDATE OF row_json ON company_staff_pages BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_staff_pages_delete AFTER DELETE ON company_staff_pages BEGIN
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=OLD.workspace_id;
END;
