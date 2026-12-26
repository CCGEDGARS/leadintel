-- Annual accounts a Danish company has filed: a few figures of its two latest years, with the file they stand in.
-- The figures are public and the same for every customer, so there is one row per register number and no workspace
-- (src/company-accounts.js). No names of people are kept.
CREATE TABLE company_accounts (
 cvr TEXT PRIMARY KEY CHECK(length(cvr)=8),
 next_at TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 row_json TEXT NOT NULL CHECK(json_valid(row_json))
);
