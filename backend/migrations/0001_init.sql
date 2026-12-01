-- Gacha DApp D1 schema（對應計劃書第 16 章）
-- D1 = SQLite；每張表都帶 chain_id，禁止跨鏈混算。

CREATE TABLE IF NOT EXISTS users (
  wallet_address TEXT NOT NULL,
  chain_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  geo_country TEXT,
  risk_flag INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (wallet_address, chain_id)
);

CREATE TABLE IF NOT EXISTS pools (
  id TEXT PRIMARY KEY,
  chain_id TEXT NOT NULL,
  contract_address TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  pack_price INTEGER NOT NULL,
  ev_target REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  starts_at INTEGER,
  ends_at INTEGER
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL REFERENCES pools(id),
  name TEXT NOT NULL,
  rarity TEXT NOT NULL,
  buyback_price REAL NOT NULL,
  backing_type TEXT NOT NULL DEFAULT 'virtual',
  cert_no TEXT,
  image_cid TEXT,
  warehouse_loc TEXT,
  status TEXT NOT NULL DEFAULT 'available'
);

CREATE TABLE IF NOT EXISTS plays (
  id TEXT PRIMARY KEY,
  user TEXT NOT NULL,
  chain_id TEXT NOT NULL,
  game TEXT NOT NULL,
  amount REAL NOT NULL,
  pool_tier TEXT NOT NULL,
  card_id TEXT REFERENCES cards(id),
  vrf_request_id TEXT,
  random_value TEXT,
  game_seed_hash TEXT,
  game_seed_reveal TEXT,
  tx_hash TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS buybacks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  play_id TEXT NOT NULL REFERENCES plays(id),
  token_id TEXT NOT NULL,
  price REAL NOT NULL,
  tx_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id TEXT NOT NULL,
  user TEXT NOT NULL,
  shipping_country TEXT,
  fee REAL,
  tracking_no TEXT,
  status TEXT NOT NULL DEFAULT 'created',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  before_json TEXT,
  after_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_plays_user ON plays(user, chain_id);
CREATE INDEX IF NOT EXISTS idx_cards_pool ON cards(pool_id, status);
CREATE INDEX IF NOT EXISTS idx_buybacks_status ON buybacks(status);
