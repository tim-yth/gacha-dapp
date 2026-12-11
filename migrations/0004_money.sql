-- On-chain money in and out: deposits (token transfers to the deposit address),
-- withdrawals (paid from the hot wallet by the money cron worker), and the
-- ledger kinds they write.

-- SQLite can't change a CHECK constraint in place: rebuild the ledger with the new
-- kinds, copying rows in commit order (listing uses rowid order, see 0002).
CREATE TABLE ledger_new (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL CHECK (kind IN ('grant', 'faucet', 'bet', 'buyback', 'adjust', 'deposit', 'withdraw', 'withdraw_refund')),
  amount_cents INTEGER NOT NULL,
  balance_after_cents INTEGER NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO ledger_new (id, account_id, kind, amount_cents, balance_after_cents, ref, created_at)
  SELECT id, account_id, kind, amount_cents, balance_after_cents, ref, created_at FROM ledger ORDER BY rowid;
DROP TABLE ledger;
ALTER TABLE ledger_new RENAME TO ledger;
CREATE INDEX ledger_account_seq ON ledger(account_id);

-- Every token transfer to the deposit address we have seen, one row per log.
-- credited: added to the sender's wallet account. unmatched: sender is not a wallet
-- account (e.g. sent from an exchange) or may not use money yet — held for the operator.
CREATE TABLE deposits (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES accounts(id),
  chain_id INTEGER NOT NULL,
  token TEXT NOT NULL,                 -- symbol from the TOKENS setting, e.g. USDT
  token_address TEXT NOT NULL,
  from_address TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  amount_raw TEXT NOT NULL,            -- token base units (decimal string)
  amount_cents INTEGER NOT NULL,       -- what was credited (raw rounded down to the cent)
  status TEXT NOT NULL CHECK (status IN ('credited', 'unmatched')),
  created_at INTEGER NOT NULL,
  UNIQUE (chain_id, tx_hash, log_index)
);
CREATE INDEX deposits_account ON deposits(account_id, created_at);
CREATE INDEX deposits_status ON deposits(status, created_at);

-- Deposit transactions a player told us about (the app sends the hash right after the
-- wallet broadcasts it), re-checked until confirmed so the balance updates within seconds.
CREATE TABLE deposit_reports (
  chain_id INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  checked_at INTEGER,
  PRIMARY KEY (chain_id, tx_hash)
);
CREATE INDEX deposit_reports_account ON deposit_reports(account_id, status);
CREATE INDEX deposit_reports_status ON deposit_reports(status, created_at);

-- Withdrawals. The balance is taken when the request is made; rejected, cancelled or
-- failed ones are refunded (ledger withdraw_refund).
--   review  → waits for the operator (over the automatic limit)
--   queued  → the cron worker will pay it
--   signed  → transaction signed and stored (raw_tx), being broadcast
--   sent    → broadcast, waiting for confirmations
--   done | failed | rejected | cancelled
CREATE TABLE withdrawals (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  chain_id INTEGER NOT NULL,
  token TEXT NOT NULL,
  token_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  amount_raw TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('review', 'queued', 'signed', 'sent', 'done', 'failed', 'rejected', 'cancelled')),
  reason TEXT,                         -- why it waits or failed (shown to the operator)
  nonce INTEGER,
  raw_tx TEXT,
  tx_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  approved_at INTEGER,                 -- the operator approved it (skips the automatic limits)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  done_at INTEGER
);
CREATE INDEX withdrawals_account ON withdrawals(account_id, created_at);
CREATE INDEX withdrawals_status ON withdrawals(status, created_at);

-- Block scanned up to, per key (e.g. 'deposits:97:<token address>').
CREATE TABLE chain_cursors (
  key TEXT PRIMARY KEY,
  block INTEGER NOT NULL
);

-- Single-runner leases (the money cron worker must never pay withdrawals twice in parallel).
CREATE TABLE leases (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  until INTEGER NOT NULL
);
