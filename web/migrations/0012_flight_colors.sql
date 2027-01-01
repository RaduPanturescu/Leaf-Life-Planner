CREATE TABLE flight_colors (
 owner TEXT NOT NULL REFERENCES users(id),
 airline_key TEXT NOT NULL,
 color TEXT NOT NULL,
 PRIMARY KEY(owner,airline_key)
);
