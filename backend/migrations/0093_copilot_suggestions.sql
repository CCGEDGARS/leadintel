CREATE TABLE IF NOT EXISTS copilot_suggestions (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('investigating','fix_in_progress','needs_your_input','awaiting_verification','fixed')),
  revision INTEGER NOT NULL DEFAULT 1,
  read_revision INTEGER NOT NULL DEFAULT 0,
  signal_active INTEGER NOT NULL CHECK(signal_active IN (0,1)),
  observed_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  verified_sha TEXT,
  proof_run TEXT,
  verification_note TEXT,
  owner_note TEXT,
  PRIMARY KEY(workspace_id,code)
);
