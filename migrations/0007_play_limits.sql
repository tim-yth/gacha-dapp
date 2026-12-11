-- Responsible play (server/limits.ts): the 18+ confirmation, limits the player sets on how much
-- they bet and lose, breaks and self-exclusion, and the play-time reminder. One row per account,
-- made the first time the player confirms their age or changes a setting.
--
-- Limits are in cents over a rolling window (day = the last 24 hours, week = the last 7 days),
-- NULL = no limit. A lower limit applies at once; a higher or removed one waits 24 hours
-- (pending_json holds the new values, pending_at when they apply).
-- A break (pause_kind 'break') or self-exclusion ('exclude') stops new rounds and extra stakes
-- until paused_until; it can be made longer but never shorter.
CREATE TABLE play_limits (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  adult_at INTEGER,
  wager_day_cents INTEGER,
  wager_week_cents INTEGER,
  loss_day_cents INTEGER,
  loss_week_cents INTEGER,
  pending_json TEXT,
  pending_at INTEGER,
  pause_kind TEXT CHECK (pause_kind IN ('break', 'exclude')),
  paused_until INTEGER,
  paused_at INTEGER,
  reminder_minutes INTEGER NOT NULL DEFAULT 60,
  updated_at INTEGER NOT NULL
);
