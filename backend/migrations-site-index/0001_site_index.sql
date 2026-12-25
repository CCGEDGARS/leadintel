-- Scout's own search engine (src/site-index.js): the public pages of company websites, searchable by their words.
-- A database of its own: it grows with the markets and not with a customer, it takes nothing of a workspace's storage,
-- and the main database keeps its plain export (one with search tables cannot be imported again).
-- No workspace stands in here: these are public pages, shared by all (Edgars, 25 Dec 2026). Scores and lists are not.
CREATE TABLE sites (
 domain TEXT PRIMARY KEY,
 markets TEXT NOT NULL DEFAULT '|',
 state TEXT NOT NULL CHECK(state IN ('read','refused','failed')),
 title TEXT NOT NULL DEFAULT '',
 pages INTEGER NOT NULL DEFAULT 0,
 read_at TEXT,
 next_at TEXT NOT NULL,
 links_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(links_json))
);
CREATE INDEX sites_next ON sites(next_at);
CREATE TABLE pages (
 id INTEGER PRIMARY KEY,
 domain TEXT NOT NULL REFERENCES sites(domain) ON DELETE CASCADE,
 kind TEXT NOT NULL,
 url TEXT NOT NULL,
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 read_at TEXT NOT NULL,
 UNIQUE(domain,url)
);
CREATE VIRTUAL TABLE page_words USING fts5(title,body,content='pages',content_rowid='id',tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER pages_insert AFTER INSERT ON pages BEGIN
 INSERT INTO page_words(rowid,title,body) VALUES(NEW.id,NEW.title,NEW.body);
END;
CREATE TRIGGER pages_delete AFTER DELETE ON pages BEGIN
 INSERT INTO page_words(page_words,rowid,title,body) VALUES('delete',OLD.id,OLD.title,OLD.body);
END;
CREATE TRIGGER pages_update AFTER UPDATE OF title,body ON pages BEGIN
 INSERT INTO page_words(page_words,rowid,title,body) VALUES('delete',OLD.id,OLD.title,OLD.body);
 INSERT INTO page_words(rowid,title,body) VALUES(NEW.id,NEW.title,NEW.body);
END;
