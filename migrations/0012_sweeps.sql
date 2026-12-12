-- Sweeping per-account deposit addresses (server/money/sweeps.ts, docs/money/README.md →
-- 每人專屬儲值地址與歸集). Money a player sends to their own deposit address (a CREATE2 clone,
-- contracts/deposits/) is credited as usual and later moved to the withdrawal wallet by the
-- sweeper wallet with StarBoxDepositFactory.sweep(salts, tokens).

-- One row per sweep transaction. Same pattern as withdrawals and anchors: the transaction is
-- signed and stored (raw_tx, nonce) before it is broadcast, so a retry only re-sends the same
-- transaction; only one sweep is in flight at a time.
--   signed → stored, being broadcast
--   sent   → broadcast, waiting to be mined and confirmed
--   done   → confirmed on chain (moved holds what the Swept events show was moved)
--   failed → reverted or can never be mined; its deposits were released for a later sweep
CREATE TABLE sweeps (
  id TEXT PRIMARY KEY,
  chain_id INTEGER NOT NULL,
  factory TEXT NOT NULL,               -- StarBoxDepositFactory the transaction calls
  items TEXT NOT NULL,                 -- JSON [{account, address, salt}] in call order
  tokens TEXT NOT NULL,                -- JSON [token address] passed to sweep()
  expected TEXT NOT NULL,              -- JSON [{address, token, raw}] balances seen when signing
  moved TEXT,                          -- JSON [{address, token, raw}] from the receipt (done)
  status TEXT NOT NULL CHECK (status IN ('signed', 'sent', 'done', 'failed')),
  reason TEXT,                         -- why it waits or failed (operator)
  nonce INTEGER NOT NULL,
  raw_tx TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  fee_wei TEXT NOT NULL,               -- gas limit × gas price the sweeper had to hold
  attempts INTEGER NOT NULL DEFAULT 1, -- broadcasts so far
  block_number INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  done_at INTEGER
);
CREATE INDEX sweeps_status ON sweeps(chain_id, status);
CREATE INDEX sweeps_created ON sweeps(chain_id, created_at);

-- Which sweep took a credited deposit's money (NULL = not yet), and when that was settled. A
-- sweep takes its deposits when it is signed (sweep_id) and marks them swept when confirmed; a
-- failed sweep sets sweep_id back to NULL. swept_at without sweep_id: nothing to sweep (the
-- address was already empty, or the deposit went to the shared deposit address, which is the
-- withdrawal wallet itself).
ALTER TABLE deposits ADD COLUMN sweep_id TEXT;
ALTER TABLE deposits ADD COLUMN swept_at INTEGER;
CREATE INDEX deposits_unswept ON deposits(chain_id, created_at) WHERE status = 'credited' AND swept_at IS NULL;

-- The sweeper's state for the owner's Telegram messages, by key:
--   low_gas   the sweeper stopped: not enough BNB for the fee (value = JSON {address, have, need, waiting})
-- Deleted again once a sweep goes out.
CREATE TABLE sweep_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  at INTEGER NOT NULL
);
