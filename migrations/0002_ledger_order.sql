-- Ledger listing follows commit order (rowid; ledger rows are never deleted), not id order:
-- rows written in the same millisecond keep their running balance in sequence.
DROP INDEX IF EXISTS ledger_account;
CREATE INDEX ledger_account_seq ON ledger(account_id);
