-- Previously issued assertions stay unusable even after an account is restored.
ALTER TABLE users ADD COLUMN revoked_at INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER revoke_old_assertions AFTER UPDATE OF active,allowed ON users
WHEN NEW.active=0 OR NEW.allowed=0
BEGIN
 UPDATE users SET revoked_at=unixepoch() WHERE id=NEW.id;
END;
