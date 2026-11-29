ALTER TABLE sessions ADD COLUMN auth_provider TEXT CHECK (auth_provider IN ('google', 'microsoft'));
