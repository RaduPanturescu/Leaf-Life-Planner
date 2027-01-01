-- Card ledger entries outlive deleted cards. Keep an owner-scoped revision even for orphaned history.
CREATE TABLE card_ledger_revisions (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  PRIMARY KEY(owner, card)
) WITHOUT ROWID;

INSERT INTO card_ledger_revisions(owner, card, revision)
SELECT owner, json_extract(details, '$.card_id'), 1 FROM items
WHERE kind='budget' AND json_extract(details, '$.budget_type')='card_entry'
  AND json_type(details, '$.card_id')='text' AND length(json_extract(details, '$.card_id'))>0
GROUP BY owner, json_extract(details, '$.card_id');

CREATE INDEX card_ledger_order ON items(owner, json_extract(details, '$.card_id'), created_at, id)
WHERE kind='budget' AND json_extract(details, '$.budget_type')='card_entry';

CREATE TRIGGER card_ledger_insert AFTER INSERT ON items
WHEN NEW.kind='budget' AND json_extract(NEW.details, '$.budget_type')='card_entry'
  AND json_type(NEW.details, '$.card_id')='text' AND length(json_extract(NEW.details, '$.card_id'))>0
BEGIN
  INSERT INTO card_ledger_revisions(owner,card,revision)
  VALUES(NEW.owner,json_extract(NEW.details,'$.card_id'),1)
  ON CONFLICT(owner,card) DO UPDATE SET revision=revision+1;
END;

CREATE TRIGGER card_ledger_delete AFTER DELETE ON items
WHEN OLD.kind='budget' AND json_extract(OLD.details, '$.budget_type')='card_entry'
  AND json_type(OLD.details, '$.card_id')='text' AND length(json_extract(OLD.details, '$.card_id'))>0
  -- A cascading owner deletion must not recreate a revision for the deleted user.
  AND EXISTS (SELECT 1 FROM users WHERE id=OLD.owner)
BEGIN
  INSERT INTO card_ledger_revisions(owner,card,revision)
  VALUES(OLD.owner,json_extract(OLD.details,'$.card_id'),1)
  ON CONFLICT(owner,card) DO UPDATE SET revision=revision+1;
END;

CREATE TRIGGER card_ledger_update AFTER UPDATE ON items
WHEN (OLD.kind='budget' AND json_extract(OLD.details,'$.budget_type')='card_entry'
      AND json_type(OLD.details,'$.card_id')='text' AND length(json_extract(OLD.details,'$.card_id'))>0)
  OR (NEW.kind='budget' AND json_extract(NEW.details,'$.budget_type')='card_entry'
      AND json_type(NEW.details,'$.card_id')='text' AND length(json_extract(NEW.details,'$.card_id'))>0)
BEGIN
  INSERT INTO card_ledger_revisions(owner,card,revision)
  SELECT OLD.owner,json_extract(OLD.details,'$.card_id'),1
  WHERE OLD.kind='budget' AND json_extract(OLD.details,'$.budget_type')='card_entry'
    AND json_type(OLD.details,'$.card_id')='text' AND length(json_extract(OLD.details,'$.card_id'))>0
  ON CONFLICT(owner,card) DO UPDATE SET revision=revision+1;
  INSERT INTO card_ledger_revisions(owner,card,revision)
  SELECT NEW.owner,json_extract(NEW.details,'$.card_id'),1
  WHERE NEW.kind='budget' AND json_extract(NEW.details,'$.budget_type')='card_entry'
    AND json_type(NEW.details,'$.card_id')='text' AND length(json_extract(NEW.details,'$.card_id'))>0
  ON CONFLICT(owner,card) DO UPDATE SET revision=revision+1;
END;
