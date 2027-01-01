ALTER TABLE push_subscriptions ADD COLUMN birthday_enabled INTEGER NOT NULL DEFAULT 0 CHECK(birthday_enabled IN (0,1));
ALTER TABLE push_subscriptions ADD COLUMN birthday_time TEXT NOT NULL DEFAULT '09:00';
