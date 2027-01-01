CREATE TABLE time_sensitive_settings (
  owner TEXT PRIMARY KEY NOT NULL REFERENCES users(id),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);
