-- Google sign-in (server/google.ts, Firebase project cccbettt): a third kind of account.
-- google_sub = the Google account's stable id (token "sub"); email is shown only to the
-- player themself. Public names stay anonymous ("玩家 4821"), never the Google name or email.
--
-- SQLite can't change a CHECK constraint in place, so the accounts table is rebuilt.
-- Other tables reference accounts(id): deferring foreign-key checks to the end of the
-- migration lets the old table be dropped and the new one take its name (D1's documented way).
PRAGMA defer_foreign_keys = true;

CREATE TABLE accounts_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('guest', 'wallet', 'google')),
  address TEXT UNIQUE,
  google_sub TEXT UNIQUE,
  email TEXT,
  display_name TEXT NOT NULL,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  wagered_cents INTEGER NOT NULL DEFAULT 0,
  returned_cents INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  faucet_next_at INTEGER,
  country TEXT,
  created_at INTEGER NOT NULL,
  CONSTRAINT balance_nonneg CHECK (balance_cents >= 0)
);

INSERT INTO accounts_new (id, kind, address, display_name, balance_cents, wagered_cents, returned_cents, plays, wins, faucet_next_at, country, created_at)
  SELECT id, kind, address, display_name, balance_cents, wagered_cents, returned_cents, plays, wins, faucet_next_at, country, created_at FROM accounts;

DROP TABLE accounts;
ALTER TABLE accounts_new RENAME TO accounts;

CREATE INDEX accounts_wagered ON accounts(wagered_cents, id);
CREATE INDEX accounts_net ON accounts((returned_cents - wagered_cents), id);

PRAGMA defer_foreign_keys = false;
