-- Optional. Old clients retain their routing and spending policy.
ALTER TABLE workspace_research_settings ADD COLUMN research_plan TEXT
 CHECK(research_plan IS NULL OR json_valid(research_plan));
