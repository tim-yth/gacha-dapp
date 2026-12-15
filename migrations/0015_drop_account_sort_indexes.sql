-- D1 counts every index entry written: these two indexes cost 2 rows on every round (each round
-- updates wagered_cents / returned_cents). They only serve the operator's player list sorted by
-- wager or net (server/admin-players.ts), which can sort the accounts table without them.
-- To bring them back: the two CREATE INDEX lines of migrations/0010_google_accounts.sql.
DROP INDEX IF EXISTS accounts_wagered;
DROP INDEX IF EXISTS accounts_net;
