-- Keep profile files in the existing quota and object lifecycle without changing item files.
ALTER TABLE users ADD COLUMN picture TEXT REFERENCES files(id);
-- Older workers consider every detached ready file abandoned.
CREATE TRIGGER protect_profile_picture BEFORE UPDATE OF state ON files
WHEN NEW.state='trash' AND EXISTS (SELECT 1 FROM users WHERE picture=OLD.id)
BEGIN
 SELECT RAISE(IGNORE);
END;
