-- Per-account deposit addresses, a withdrawal address book, and the deposit rollover
-- (server/money/addresses.ts, deposits.ts, withdrawals.ts; docs/money/README.md).

-- Each account's own deposit address on a chain: a CREATE2 clone of StarBoxDepositForwarder
-- (shared/deposit-address.ts depositAddressFor), assigned the first time the account needs it.
-- Money sent there from anywhere (another wallet, an exchange) is credited to account_id.
--   address  checksummed
--   salt     the CREATE2 salt used (depositSalt(account_id)), kept for the sweeper
CREATE TABLE deposit_addresses (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  chain_id INTEGER NOT NULL,
  address TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, chain_id),
  UNIQUE (chain_id, address)
);

-- Which address a deposit was sent to: a deposit_addresses.address, or NULL for the shared
-- DEPOSIT_ADDRESS (every deposit before this migration, and wallet deposits that still use it).
ALTER TABLE deposits ADD COLUMN to_address TEXT;

-- Saved withdrawal addresses. A wallet account's own wallet is always usable and is not stored here.
--   active_at    usable from this time (created_at + WITHDRAW_ADDRESS_DELAY_MINUTES), so a
--                stolen session can't add an address and withdraw to it right away
--   removed_at   removed by the player (NULL = in the book). Adding it again revives the row
--                with a new created_at / active_at.
--   notified_at  the owner was told in Telegram that this address was added
CREATE TABLE withdraw_addresses (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  chain_id INTEGER NOT NULL,
  address TEXT NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL,
  active_at INTEGER NOT NULL,
  removed_at INTEGER,
  notified_at INTEGER,
  PRIMARY KEY (account_id, chain_id, address)
);
CREATE INDEX withdraw_addresses_notify ON withdraw_addresses(notified_at, created_at);

-- Still to stake before a withdrawal is allowed: each credited deposit adds amount × DEPOSIT_ROLLOVER,
-- each stake (round start, double, split) takes its amount off, never below 0.
ALTER TABLE accounts ADD COLUMN wager_due_cents INTEGER NOT NULL DEFAULT 0;
