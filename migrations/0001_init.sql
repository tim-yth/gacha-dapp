-- 星匣 StarBox · D1 schema for the /api Pages Functions (server/).
--
-- Conventions
--   * Money is integer cents (USDT × 100). Times are epoch milliseconds.
--   * Ids are time-sortable strings (base36 time + random), so ORDER BY id = creation order.
--   * Every balance change writes a ledger row in the same D1 batch (a batch is one transaction).
--   * Overdraft is impossible: accounts.balance_nonneg aborts any batch that would go below 0.
--   * Compare-and-swap: a batch starts with
--       INSERT INTO batch_guard (tripped) SELECT 1 WHERE <precondition no longer holds>
--     which trips batch_guard_tripped and rolls the whole batch back (the server then retries).

-- Players. Guests are created on first visit, wallet accounts on first wallet sign-in.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('guest', 'wallet')),
  address TEXT UNIQUE,                        -- checksummed address (wallet accounts only)
  display_name TEXT NOT NULL,                 -- "訪客 4821" / "0x7a3f…9c2E"
  balance_cents INTEGER NOT NULL DEFAULT 0,
  wagered_cents INTEGER NOT NULL DEFAULT 0,   -- total staked, incl. doubles
  returned_cents INTEGER NOT NULL DEFAULT 0,  -- total credited by sell-backs
  plays INTEGER NOT NULL DEFAULT 0,           -- settled rounds
  wins INTEGER NOT NULL DEFAULT 0,            -- settled rounds with payout > stake
  faucet_next_at INTEGER,                     -- testnet faucet cooldown end
  country TEXT,                               -- last seen country (GEO_BLOCK log/enforce)
  created_at INTEGER NOT NULL,
  CONSTRAINT balance_nonneg CHECK (balance_cents >= 0)
);

-- Cookie sessions (sb_session). Only sha256(token) is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_account ON sessions(account_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

-- Wallet sign-in nonces: single use, valid 10 minutes.
CREATE TABLE siwe_nonces (
  nonce TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX siwe_nonces_created ON siwe_nonces(created_at);

-- Provably fair seed pairs. Exactly one active pair per account. `nonce` is the
-- nonce of the account's next round; server_seed stays secret until revealed.
CREATE TABLE seeds (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  server_seed TEXT NOT NULL,
  server_seed_hash TEXT NOT NULL,
  client_seed TEXT NOT NULL,
  nonce INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('active', 'revealed')),
  created_at INTEGER NOT NULL,
  revealed_at INTEGER
);
CREATE UNIQUE INDEX seeds_one_active ON seeds(account_id) WHERE status = 'active';
CREATE INDEX seeds_account ON seeds(account_id, id);

-- Rounds. state_json holds the engine's hidden state and is never sent to clients;
-- view_json is the last client-safe view. actions_json lists the actions exactly
-- as passed to the engine (incl. the server-computed crash cash-out point), so
-- replay(engine, seeds, params_json, actions_json) reproduces the round.
CREATE TABLE plays (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  game TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,              -- base bet
  stake_units REAL NOT NULL DEFAULT 1,        -- total stake in base-bet units (2 after a double)
  stake_cents INTEGER NOT NULL,               -- charged so far = round(amount × units)
  params_json TEXT NOT NULL,
  state_json TEXT NOT NULL,
  view_json TEXT NOT NULL,
  actions_json TEXT NOT NULL DEFAULT '[]',
  rng_cursor INTEGER NOT NULL DEFAULT 0,      -- floats consumed so far (resume point)
  steps INTEGER NOT NULL DEFAULT 0,           -- applied actions (compare-and-swap version)
  status TEXT NOT NULL CHECK (status IN ('active', 'settled')),
  payout_cents INTEGER,                       -- = buyback of the minted card
  mult REAL,                                  -- round(payout ÷ stake, 2)
  summary TEXT,
  seed_id TEXT NOT NULL REFERENCES seeds(id),
  client_seed TEXT NOT NULL,
  nonce INTEGER NOT NULL,
  ends_at INTEGER,                            -- time-based games: when it resolves on its own (secret)
  feed INTEGER NOT NULL DEFAULT 0,            -- 1 = listed in the public win feed
  started_at INTEGER NOT NULL,
  settled_at INTEGER
);
CREATE UNIQUE INDEX plays_one_active ON plays(account_id, game) WHERE status = 'active';
CREATE UNIQUE INDEX plays_seed_nonce ON plays(seed_id, nonce);
CREATE INDEX plays_account ON plays(account_id, id);
CREATE INDEX plays_account_game ON plays(account_id, game, id);
CREATE INDEX plays_feed ON plays(settled_at) WHERE feed = 1;

-- Collectible cards: exactly one per settled round. buyback_cents = round(amount × payoutMult).
-- escrow = sellable until expires_at (72 h); kept = player kept it (or buyback 0);
-- sold = credited back (sale_ref groups one sell request); expired = window passed.
CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  play_id TEXT NOT NULL UNIQUE REFERENCES plays(id),
  card_id TEXT NOT NULL,
  rarity TEXT NOT NULL,
  game TEXT NOT NULL,
  stake_cents INTEGER NOT NULL,
  mult REAL NOT NULL,
  buyback_cents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('escrow', 'sold', 'kept', 'expired')),
  obtained_at INTEGER NOT NULL,
  expires_at INTEGER,
  sold_at INTEGER,
  sale_ref TEXT
);
CREATE INDEX cards_account ON cards(account_id, id);
CREATE INDEX cards_account_status ON cards(account_id, status, id);
CREATE INDEX cards_escrow_expiry ON cards(expires_at) WHERE status = 'escrow';
CREATE INDEX cards_sale ON cards(sale_ref) WHERE sale_ref IS NOT NULL;

-- Balance history. amount_cents is signed; ref = play id (bet) or card id (buyback).
CREATE TABLE ledger (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL CHECK (kind IN ('grant', 'faucet', 'bet', 'buyback', 'adjust')),
  amount_cents INTEGER NOT NULL,
  balance_after_cents INTEGER NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX ledger_account ON ledger(account_id, id);

-- Fixed-window rate limit counters (key = scope:subject:window).
CREATE TABLE rate_counters (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX rate_counters_expiry ON rate_counters(expires_at);

-- Operator switches (key 'paused' = '1' stops new rounds).
CREATE TABLE admin_flags (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);

-- Always empty: see "Compare-and-swap" above.
CREATE TABLE batch_guard (
  tripped INTEGER NOT NULL,
  CONSTRAINT batch_guard_tripped CHECK (tripped = 0)
);
