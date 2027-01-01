CREATE TABLE investment_watchlist (
 id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES users(id),
 symbol TEXT NOT NULL, exchange TEXT NOT NULL, currency TEXT NOT NULL, name TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(owner, symbol, exchange, currency)
);
