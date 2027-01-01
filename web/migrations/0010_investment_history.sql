CREATE TABLE investment_history (
 owner TEXT NOT NULL REFERENCES users(id),
 date TEXT NOT NULL,
 eur REAL NOT NULL CHECK(eur >= 0),
 usd REAL NOT NULL CHECK(usd >= 0),
 observed_at TEXT NOT NULL,
 oldest_fetched_at TEXT,
 oldest_market_as_of TEXT,
 PRIMARY KEY(owner, date)
);
