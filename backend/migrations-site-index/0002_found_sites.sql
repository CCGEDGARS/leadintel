-- Companies the engine finds by itself (src/site-index.js followLinks): addresses that the sites of the market maps
-- link to, their customers, partners and suppliers, with the sites that named them. They are read like any other site.
ALTER TABLE sites ADD COLUMN followed_at TEXT;
CREATE TABLE found_sites (
 domain TEXT PRIMARY KEY,
 market TEXT NOT NULL,
 sources_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(sources_json)),
 found_at TEXT NOT NULL
);
CREATE INDEX found_sites_at ON found_sites(found_at);
