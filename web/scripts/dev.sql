-- Local example only. Never run this seed on a live database.
INSERT OR IGNORE INTO users (id,email,admin,name) VALUES ('00000000-0000-4000-8000-000000000001','admin@example.test',1,'Local admin');
INSERT OR IGNORE INTO users (id,email,name) VALUES ('00000000-0000-4000-8000-000000000002','member@example.test','Local member');
