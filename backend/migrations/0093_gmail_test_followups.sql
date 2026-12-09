-- Test inbox mode (owner decision 9 Dec 2026): a [TEST] send may carry one
-- owner-scheduled follow-up in the same Gmail thread, sent only to the owner's
-- own sign-in address and stopped by any reply. Columns stay on the test
-- ledger so test traffic never enters campaign, CRM or conversation tables.
ALTER TABLE gmail_test_messages ADD COLUMN gmail_thread_id TEXT;
ALTER TABLE gmail_test_messages ADD COLUMN followup_body TEXT;
ALTER TABLE gmail_test_messages ADD COLUMN followup_html_body TEXT;
ALTER TABLE gmail_test_messages ADD COLUMN followup_due_at TEXT;
ALTER TABLE gmail_test_messages ADD COLUMN followup_status TEXT CHECK(followup_status IS NULL OR followup_status IN ('scheduled','sending','sent','stopped_reply','cancelled','held'));
ALTER TABLE gmail_test_messages ADD COLUMN followup_gmail_message_id TEXT;
ALTER TABLE gmail_test_messages ADD COLUMN followup_sent_at TEXT;
ALTER TABLE gmail_test_messages ADD COLUMN followup_reply_at TEXT;
ALTER TABLE gmail_test_messages ADD COLUMN followup_error TEXT;
CREATE INDEX gmail_test_followups_due ON gmail_test_messages(followup_status,followup_due_at);
