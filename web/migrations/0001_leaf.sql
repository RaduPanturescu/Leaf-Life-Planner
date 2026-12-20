-- Local UUIDs are independent of Cloudflare Access identities.
CREATE TABLE users (
 id TEXT PRIMARY KEY NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE,
 subject TEXT UNIQUE, name TEXT NOT NULL DEFAULT '',
 admin INTEGER NOT NULL DEFAULT 0 CHECK(admin IN (0,1)),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 allowed INTEGER NOT NULL DEFAULT 1 CHECK(allowed IN (0,1)),
 colors TEXT, CHECK(admin=0 OR (active=1 AND allowed=1))
);
CREATE UNIQUE INDEX one_admin ON users(admin) WHERE admin=1;
CREATE TABLE settings (
 id INTEGER PRIMARY KEY CHECK(id=1), registration INTEGER NOT NULL DEFAULT 1,
 cap INTEGER NOT NULL DEFAULT 8000000000 CHECK(cap BETWEEN 1000000000 AND 1000000000000)
);
INSERT INTO settings (id) VALUES (1);
CREATE TABLE changes (actor TEXT NOT NULL, action TEXT NOT NULL, changed_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE items (
 id TEXT NOT NULL PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL, title TEXT NOT NULL, date TEXT, priority TEXT NOT NULL,
 notes TEXT NOT NULL, completed INTEGER NOT NULL, details TEXT NOT NULL CHECK(json_valid(details)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 parent TEXT GENERATED ALWAYS AS (CASE WHEN json_extract(details,'$.entity_type')='activity' THEN json_extract(details,'$.parent_id') END) STORED,
 UNIQUE(owner,id), FOREIGN KEY(owner,parent) REFERENCES items(owner,id) ON DELETE RESTRICT
);
CREATE INDEX by_kind ON items(owner,kind,date);
CREATE INDEX by_parent ON items(owner,parent);
CREATE TRIGGER valid_parent BEFORE INSERT ON items WHEN NEW.parent IS NOT NULL
BEGIN
 SELECT RAISE(ABORT,'invalid parent') WHERE NOT EXISTS(
  SELECT 1 FROM items WHERE owner=NEW.owner AND id=NEW.parent AND kind=NEW.kind AND json_extract(details,'$.entity_type')='record'
 );
END;
CREATE TRIGGER immutable_link BEFORE UPDATE ON items WHEN NEW.kind<>OLD.kind OR NEW.parent IS NOT OLD.parent OR
 json_extract(NEW.details,'$.entity_type') IS NOT json_extract(OLD.details,'$.entity_type')
BEGIN SELECT RAISE(ABORT,'immutable relation'); END;
-- All states count until R2 deletion succeeds. Deleting an item detaches its files.
CREATE TABLE files (
 id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES users(id), item TEXT REFERENCES items(id) ON DELETE SET NULL,
 mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0), created INTEGER NOT NULL, position INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','ready','trash'))
);
CREATE INDEX by_item ON files(owner,item);
CREATE TRIGGER file_owner BEFORE UPDATE OF item ON files WHEN NEW.item IS NOT NULL
BEGIN
 SELECT RAISE(ABORT,'wrong owner') WHERE NOT EXISTS(SELECT 1 FROM items WHERE owner=NEW.owner AND id=NEW.item);
END;
CREATE TRIGGER quota BEFORE INSERT ON files
BEGIN
 SELECT RAISE(ABORT,'storage full') WHERE (SELECT COALESCE(sum(bytes),0) FROM files)+NEW.bytes>(SELECT cap FROM settings WHERE id=1);
END;
CREATE TABLE operations (month TEXT PRIMARY KEY, writes INTEGER NOT NULL DEFAULT 0, reads INTEGER NOT NULL DEFAULT 0);
