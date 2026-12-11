-- Operator dashboard (/admin, server/admin-*.ts).
--
-- plays_admin covers every range total the dashboard reads (id range = time range, see
-- server/util.ts timePrefix), so those scans stay in this narrow index instead of
-- reading the wide play rows with their JSON state.
CREATE INDEX plays_admin ON plays(id, status, game, account_id, stake_cents, payout_cents, mult, started_at);

-- Player list sorted by amount staked and by the player's result (sell-backs − stakes).
CREATE INDEX accounts_wagered ON accounts(wagered_cents, id);
CREATE INDEX accounts_net ON accounts((returned_cents - wagered_cents), id);
