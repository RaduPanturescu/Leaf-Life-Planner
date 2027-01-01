-- UTC Unix seconds of the most recently recorded authenticated request.
ALTER TABLE users ADD COLUMN last_activity INTEGER;
