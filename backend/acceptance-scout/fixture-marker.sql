CREATE TABLE IF NOT EXISTS scout_acceptance_marker (id INTEGER PRIMARY KEY CHECK(id=1), purpose TEXT NOT NULL);
INSERT OR IGNORE INTO scout_acceptance_marker (id,purpose) VALUES (1,'scout-fixture-only-v1');
