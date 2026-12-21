-- Additive, workspace-owned library and immutable reviewed campaign versions.
CREATE TABLE studio_versions(
 workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 id TEXT NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('template','campaign')),
 name TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)), author TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(workspace_id,id,revision)
);
CREATE TRIGGER studio_storage AFTER INSERT ON studio_versions BEGIN
 INSERT OR IGNORE INTO workspace_storage_accounts(workspace_id) VALUES(NEW.workspace_id);
 SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_storage_accounts WHERE workspace_id=NEW.workspace_id AND records_bytes+length(CAST(NEW.data AS BLOB))+512>CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) THEN RAISE(ABORT,'WORKSPACE_STORAGE_FULL') END;
 UPDATE workspace_storage_accounts SET records_bytes=records_bytes+length(CAST(NEW.data AS BLOB))+512 WHERE workspace_id=NEW.workspace_id;
END;
CREATE TABLE studio_runs(
 workspace_id TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,owner TEXT NOT NULL,
 approval_token TEXT NOT NULL,external_confirmed INTEGER NOT NULL,timezone TEXT NOT NULL,
 mailbox TEXT NOT NULL,binding TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('active','paused','cancelled','finished')),
 approved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,id,revision) REFERENCES studio_versions(workspace_id,id,revision) ON DELETE CASCADE
);
CREATE TABLE studio_jobs(
 workspace_id TEXT NOT NULL,id TEXT NOT NULL,recipient TEXT NOT NULL COLLATE NOCASE,
 step INTEGER NOT NULL DEFAULT 0,due TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',
 sent INTEGER NOT NULL DEFAULT 0,reason TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(workspace_id,id,recipient),
 FOREIGN KEY(workspace_id,id) REFERENCES studio_runs(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX studio_due ON studio_jobs(state,due);
CREATE UNIQUE INDEX studio_single_active ON studio_jobs(workspace_id,recipient) WHERE state IN ('queued','sending','unknown');
CREATE TABLE studio_receipts(
 workspace_id TEXT NOT NULL,id TEXT NOT NULL,recipient TEXT NOT NULL COLLATE NOCASE,step INTEGER NOT NULL,
 message_id TEXT NOT NULL UNIQUE,day TEXT NOT NULL,
 PRIMARY KEY(workspace_id,id,recipient,step),
 FOREIGN KEY(workspace_id,id,recipient) REFERENCES studio_jobs(workspace_id,id,recipient) ON DELETE CASCADE
);
CREATE INDEX studio_totals ON studio_receipts(workspace_id,id,day);
-- Rolling reservation, shared across every writer, including tests and aliases using the same connected address.
CREATE TABLE outbound_slots(
 slot TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, mailbox TEXT NOT NULL COLLATE NOCASE,
 reserved INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX outbound_workspace ON outbound_slots(workspace_id,reserved);
CREATE INDEX outbound_mailbox ON outbound_slots(mailbox,reserved);
INSERT INTO outbound_slots SELECT 'g:'||m.id,m.workspace_id,COALESCE(c.google_email,'unknown:'||m.workspace_id),unixepoch(COALESCE(m.sent_at,m.created_at)) FROM gmail_messages m LEFT JOIN gmail_connections c ON c.workspace_id=m.workspace_id WHERE m.status IN ('sent','sending') AND unixepoch(COALESCE(m.sent_at,m.created_at))>=unixepoch()-86400;
INSERT INTO outbound_slots SELECT 'm:'||m.id,m.workspace_id,COALESCE(c.microsoft_email,'unknown:'||m.workspace_id),unixepoch(COALESCE(m.sent_at,m.created_at)) FROM microsoft_mail_messages m LEFT JOIN microsoft_mail_connections c ON c.workspace_id=m.workspace_id WHERE m.status IN ('sent','sending') AND unixepoch(COALESCE(m.sent_at,m.created_at))>=unixepoch()-86400;
INSERT INTO outbound_slots SELECT 't:'||m.id,m.workspace_id,COALESCE(c.google_email,'unknown:'||m.workspace_id),unixepoch(COALESCE(m.sent_at,m.created_at)) FROM gmail_test_messages m LEFT JOIN gmail_connections c ON c.workspace_id=m.workspace_id WHERE m.status IN ('sent','sending') AND unixepoch(COALESCE(m.sent_at,m.created_at))>=unixepoch()-86400;
INSERT INTO outbound_slots SELECT 'f:'||m.id,m.workspace_id,COALESCE(c.google_email,'unknown:'||m.workspace_id),unixepoch(COALESCE(m.followup_sent_at,m.created_at)) FROM gmail_test_messages m LEFT JOIN gmail_connections c ON c.workspace_id=m.workspace_id WHERE m.followup_status IN ('sent','sending') AND unixepoch(COALESCE(m.followup_sent_at,m.created_at))>=unixepoch()-86400;
CREATE TRIGGER outbound_daily_limit BEFORE INSERT ON outbound_slots BEGIN
 SELECT CASE WHEN
 (SELECT count(*) FROM outbound_slots WHERE workspace_id=NEW.workspace_id AND reserved>unixepoch()-86400)>=COALESCE((SELECT workspace_daily_limit FROM outreach_automation_policies WHERE workspace_id=NEW.workspace_id),5)
 OR (SELECT count(*) FROM outbound_slots WHERE mailbox=NEW.mailbox AND reserved>unixepoch()-86400)>=COALESCE((SELECT mailbox_daily_limit FROM outreach_automation_policies WHERE workspace_id=NEW.workspace_id),5)
 THEN RAISE(ABORT,'OUTBOUND_DAILY_LIMIT') END;
END;
CREATE TRIGGER outbound_prune AFTER INSERT ON outbound_slots BEGIN
 DELETE FROM outbound_slots WHERE rowid IN (SELECT rowid FROM outbound_slots WHERE reserved<=unixepoch()-172800 LIMIT 25);
END;
CREATE INDEX outbound_expiry ON outbound_slots(reserved);
CREATE TRIGGER outbound_g AFTER INSERT ON gmail_messages
 WHEN NEW.status='sending'  BEGIN
 INSERT INTO outbound_slots(slot,workspace_id,mailbox) VALUES('g:'||NEW.id,NEW.workspace_id,COALESCE((SELECT google_email FROM gmail_connections WHERE workspace_id=NEW.workspace_id),'unknown:'||NEW.workspace_id));
END;
CREATE TRIGGER outbound_g_confirmed AFTER UPDATE OF status ON gmail_messages WHEN NEW.status='sent' AND OLD.status='sending' BEGIN
 UPDATE outbound_slots SET reserved=unixepoch() WHERE slot='g:'||NEW.id;
END;
CREATE TRIGGER outbound_m AFTER INSERT ON microsoft_mail_messages
 WHEN NEW.status='sending'  BEGIN
 INSERT INTO outbound_slots(slot,workspace_id,mailbox) VALUES('m:'||NEW.id,NEW.workspace_id,COALESCE((SELECT microsoft_email FROM microsoft_mail_connections WHERE workspace_id=NEW.workspace_id),'unknown:'||NEW.workspace_id));
END;
CREATE TRIGGER outbound_m_confirmed AFTER UPDATE OF status ON microsoft_mail_messages WHEN NEW.status='sent' AND OLD.status='sending' BEGIN
 UPDATE outbound_slots SET reserved=unixepoch() WHERE slot='m:'||NEW.id;
END;
CREATE TRIGGER outbound_t AFTER INSERT ON gmail_test_messages
 WHEN NEW.status='sending'  BEGIN
 INSERT INTO outbound_slots(slot,workspace_id,mailbox) VALUES('t:'||NEW.id,NEW.workspace_id,COALESCE((SELECT google_email FROM gmail_connections WHERE workspace_id=NEW.workspace_id),'unknown:'||NEW.workspace_id));
END;
CREATE TRIGGER outbound_t_confirmed AFTER UPDATE OF status ON gmail_test_messages WHEN NEW.status='sent' AND OLD.status='sending' BEGIN
 UPDATE outbound_slots SET reserved=unixepoch() WHERE slot='t:'||NEW.id;
END;
CREATE TRIGGER outbound_f AFTER UPDATE OF followup_status ON gmail_test_messages
 WHEN NEW.followup_status='sending' AND OLD.followup_status='scheduled' BEGIN
 INSERT INTO outbound_slots(slot,workspace_id,mailbox) VALUES('f:'||NEW.id,NEW.workspace_id,COALESCE((SELECT google_email FROM gmail_connections WHERE workspace_id=NEW.workspace_id),'unknown:'||NEW.workspace_id));
END;
CREATE TRIGGER outbound_f_confirmed AFTER UPDATE OF followup_status ON gmail_test_messages WHEN NEW.followup_status='sent' AND OLD.followup_status='sending' BEGIN
 UPDATE outbound_slots SET reserved=unixepoch() WHERE slot='f:'||NEW.id;
END;

-- A rejected legacy attempt can be retried under the same message ID.
-- Re-reserve atomically using the current connection and current limits.
CREATE TRIGGER outbound_g_retry AFTER UPDATE OF status ON gmail_messages
 WHEN NEW.status='sending' AND OLD.status='failed' BEGIN
 DELETE FROM outbound_slots WHERE slot='g:'||NEW.id;
 INSERT INTO outbound_slots(slot,workspace_id,mailbox) VALUES('g:'||NEW.id,NEW.workspace_id,COALESCE((SELECT google_email FROM gmail_connections WHERE workspace_id=NEW.workspace_id),'unknown:'||NEW.workspace_id));
END;
