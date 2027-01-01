CREATE TABLE overdue_prompt_dismissals (
  owner TEXT NOT NULL,
  item TEXT NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY(owner, item, day),
  FOREIGN KEY(owner, item) REFERENCES items(owner, id) ON DELETE CASCADE
);
CREATE INDEX overdue_prompt_dismissals_day ON overdue_prompt_dismissals(owner, day);
