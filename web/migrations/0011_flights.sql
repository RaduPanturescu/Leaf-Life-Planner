CREATE TABLE flights (
 id TEXT PRIMARY KEY NOT NULL,
 owner TEXT NOT NULL REFERENCES users(id),
 date TEXT NOT NULL,
 origin TEXT NOT NULL,
 destination TEXT NOT NULL,
 airline TEXT NOT NULL DEFAULT '',
 flight_number TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL
);
CREATE INDEX flights_by_owner_date ON flights(owner,date,id);
CREATE TABLE flight_settings (
 owner TEXT PRIMARY KEY NOT NULL REFERENCES users(id),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);
