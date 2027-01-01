CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  timezone TEXT NOT NULL,
  event_enabled INTEGER NOT NULL CHECK(event_enabled IN (0,1)),
  todo_enabled INTEGER NOT NULL CHECK(todo_enabled IN (0,1)),
  event_time TEXT NOT NULL,
  todo_time TEXT NOT NULL
);
CREATE INDEX push_subscriptions_owner ON push_subscriptions(owner);

CREATE TABLE push_deliveries (
  id TEXT PRIMARY KEY NOT NULL,
  subscription TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  day TEXT NOT NULL,
  slot TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0 CHECK(sent IN (0,1)),
  UNIQUE(subscription,item,day,slot)
);
CREATE INDEX push_deliveries_day ON push_deliveries(day);
