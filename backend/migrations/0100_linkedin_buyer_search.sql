-- LinkedIn profile search in every buyer search. On for every workspace (owner's decision, 23 Dec 2026);
-- a workspace owner can turn it off in Settings.
ALTER TABLE workspace_research_settings ADD COLUMN linkedin_buyer_search INTEGER NOT NULL DEFAULT 1
 CHECK(linkedin_buyer_search IN (0,1));
