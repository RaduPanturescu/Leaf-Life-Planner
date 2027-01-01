-- The durable request receipt survives holding and budget-item edits or deletion.
CREATE TABLE investment_sales (
 request_id TEXT PRIMARY KEY NOT NULL,
 owner TEXT NOT NULL REFERENCES users(id),
 payload TEXT NOT NULL,
 holding_id TEXT NOT NULL,
 holding_version TEXT NOT NULL,
 original_shares REAL NOT NULL,
 remaining_shares REAL NOT NULL,
 item_id TEXT NOT NULL,
 title TEXT NOT NULL,
 sale_date TEXT NOT NULL,
 details TEXT NOT NULL CHECK(json_valid(details)),
 created_at TEXT NOT NULL
);
-- An insert and its trigger are one atomic D1 transaction, including all effects.
CREATE TRIGGER investment_sale_apply AFTER INSERT ON investment_sales
BEGIN
 UPDATE investment_holdings SET shares=NEW.remaining_shares,updated_at=NEW.created_at
  WHERE owner=NEW.owner AND id=NEW.holding_id AND updated_at=NEW.holding_version
   AND shares=NEW.original_shares AND NEW.remaining_shares>0;
 DELETE FROM investment_holdings
  WHERE owner=NEW.owner AND id=NEW.holding_id AND updated_at=NEW.holding_version
   AND shares=NEW.original_shares AND NEW.remaining_shares=0;
 INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
  VALUES(NEW.item_id,NEW.owner,'budget',NEW.title,NEW.sale_date,'medium','',0,NEW.details,NEW.created_at,NEW.created_at);
END;
