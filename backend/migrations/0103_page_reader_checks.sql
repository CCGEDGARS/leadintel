-- One row per UTC day and page reader: did LeadIntel's own reader open a page of our own site that day.
-- Platform health only, no customer data. Rollback: DROP TABLE page_reader_checks.
CREATE TABLE page_reader_checks (
 day TEXT NOT NULL,
 reader TEXT NOT NULL,
 ok INTEGER NOT NULL DEFAULT 0 CHECK(ok IN (0,1)),
 tries INTEGER NOT NULL DEFAULT 0,
 code TEXT NOT NULL DEFAULT '',
 ms INTEGER NOT NULL DEFAULT 0,
 checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(day,reader)
);
