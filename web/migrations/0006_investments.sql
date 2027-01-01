-- Account removal revokes access but retains the user and owned data, as for items and files.
CREATE TABLE investment_holdings (
 id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES users(id),
 symbol TEXT NOT NULL, exchange TEXT NOT NULL, shares REAL NOT NULL,
 average_price REAL NOT NULL, currency TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX investment_holdings_owner ON investment_holdings(owner);

-- Provider cache and quota are shared across all accounts and worker instances.
CREATE TABLE market_cache (
 key TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE market_locks (
 key TEXT PRIMARY KEY NOT NULL, token TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE market_quota (
 id INTEGER PRIMARY KEY, created INTEGER NOT NULL, credits INTEGER NOT NULL
);
CREATE INDEX market_quota_created ON market_quota(created);
