-- Withdrawal checks look up "is this one of our deposit addresses on ANY network" by address alone
-- (server/money/addresses.ts isOwnAddress); the UNIQUE (chain_id, address) index can't serve that.
CREATE INDEX IF NOT EXISTS deposit_addresses_address ON deposit_addresses(address);
