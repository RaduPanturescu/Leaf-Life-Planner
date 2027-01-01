CREATE TABLE fx_history (
 market_date TEXT PRIMARY KEY,
 usd_eur REAL NOT NULL CHECK(usd_eur > 0),
 provider_as_of TEXT NOT NULL,
 fetched_at TEXT NOT NULL,
 market_state_checked_at TEXT NOT NULL
);

CREATE TABLE fx_schedule_state (
 key TEXT PRIMARY KEY,
 next_attempt INTEGER NOT NULL
);
