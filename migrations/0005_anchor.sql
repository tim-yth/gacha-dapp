-- On-chain anchoring (server/anchor/, docs/anchor/README.md): every seed commitment and
-- every settled round goes into a Merkle tree whose root is written to the StarBoxAnchor
-- contract, so anyone can later prove a record hasn't changed since.

-- One row per batch. Same pattern as withdrawals: the transaction is signed and stored
-- (raw_tx) before it is broadcast, so a retry only re-sends the same transaction.
--   signed → stored, being broadcast
--   sent   → broadcast, waiting to be mined and confirmed
--   done   → confirmed on chain
--   failed → reverted or can never be mined; its records were released and go into a later batch
CREATE TABLE anchors (
  id TEXT PRIMARY KEY,
  chain_id INTEGER NOT NULL,
  contract TEXT NOT NULL,              -- StarBoxAnchor address the transaction calls
  first_seq INTEGER NOT NULL,          -- record number of idx 0 (batches are numbered back to back)
  count INTEGER NOT NULL CHECK (count > 0),
  root TEXT NOT NULL,                  -- 0x + 64 hex
  status TEXT NOT NULL CHECK (status IN ('signed', 'sent', 'done', 'failed')),
  reason TEXT,                         -- why it waits or failed (operator)
  nonce INTEGER NOT NULL,
  raw_tx TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  block_number INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  done_at INTEGER
);
CREATE INDEX anchors_status ON anchors(chain_id, status);
CREATE INDEX anchors_created ON anchors(chain_id, created_at);

-- The records of a batch, in tree order. leaf is what was hashed into the tree, so the tree
-- (and any proof) can be rebuilt from these rows alone. A record is in at most one live batch.
CREATE TABLE anchor_items (
  anchor_id TEXT NOT NULL REFERENCES anchors(id),
  idx INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('seed', 'round')),
  ref TEXT NOT NULL,                   -- seeds.id or plays.id
  leaf TEXT NOT NULL,
  PRIMARY KEY (anchor_id, idx),
  UNIQUE (kind, ref)
);

-- Which batch a record went into (NULL = not yet), so the job finds new records by index.
ALTER TABLE seeds ADD COLUMN anchor_id TEXT;
ALTER TABLE plays ADD COLUMN anchor_id TEXT;
CREATE INDEX seeds_unanchored ON seeds(created_at, id) WHERE anchor_id IS NULL;
CREATE INDEX plays_unanchored ON plays(settled_at, id) WHERE status = 'settled' AND anchor_id IS NULL;
