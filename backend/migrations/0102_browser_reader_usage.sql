-- Browser time used by LeadIntel's own browser page reader (Cloudflare Browser Run), one row per UTC day.
-- The reader reserves time here before it opens a page and stops for the day at its allowance, so its use stays
-- inside the browser time the Workers plan includes (Free: 10 minutes a day; Paid: 10 hours a month).
-- Platform counter, no customer data. Rollback: DROP TABLE browser_reader_usage.
CREATE TABLE browser_reader_usage (
 day TEXT PRIMARY KEY,
 ms INTEGER NOT NULL DEFAULT 0 CHECK(ms>=0),
 reads INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
