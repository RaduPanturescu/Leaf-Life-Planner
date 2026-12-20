-- Inserting a failing check aborts the entire batch, including any file changes.
CREATE TABLE write_guard (reason TEXT NOT NULL CONSTRAINT stale_write CHECK(reason='ok'));
