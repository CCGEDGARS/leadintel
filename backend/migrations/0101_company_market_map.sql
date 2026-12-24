-- The market map: every company a workspace's searches have met in one country, kept once
-- per site, with how far it got (seen, read, graded, refused). Lists come and go; this stays, so
-- a company is not found, read and paid for again by the next list.
-- Derived data: every row can be rebuilt from the workspace's saved lists. Rollback is
-- DROP TABLE company_market_map (its three triggers go with it); nothing else reads it yet.
CREATE TABLE company_market_map (
 workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 market TEXT NOT NULL, domain TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('seen','read','graded','refused')),
 score INTEGER,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 row_json TEXT NOT NULL CHECK(json_valid(row_json)),
 PRIMARY KEY(workspace_id,market,domain)
);
CREATE INDEX company_market_map_rank ON company_market_map(workspace_id,market,state,score);
CREATE TRIGGER storage_company_market_map_insert AFTER INSERT ON company_market_map BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_market_map_update AFTER UPDATE OF row_json ON company_market_map BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB))>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.row_json AS BLOB))-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER storage_company_market_map_delete AFTER DELETE ON company_market_map BEGIN
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes-length(CAST(OLD.row_json AS BLOB)) WHERE workspace_id=OLD.workspace_id;
END;
