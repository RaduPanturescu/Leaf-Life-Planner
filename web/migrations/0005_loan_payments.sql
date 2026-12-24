-- Payment identities outlive edits or deletion of their associated budget entries.
CREATE TABLE loan_payments (
 owner TEXT NOT NULL, loan TEXT NOT NULL, installment INTEGER NOT NULL CHECK(installment > 0),
 PRIMARY KEY(owner, loan, installment),
 FOREIGN KEY(owner, loan) REFERENCES items(owner, id) ON DELETE CASCADE
);
