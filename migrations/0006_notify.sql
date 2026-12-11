-- Telegram messages to the owner (server/notify/, docs/money/README.md), sent by the money
-- cron worker. A message is marked only after Telegram has accepted it, so it is retried
-- until it goes out, and a run that sees the mark never sends it again.

-- The owner was told that this withdrawal waits for review. One that goes back to review
-- after an approval (approved_at later than this) is told again.
ALTER TABLE withdrawals ADD COLUMN notified_at INTEGER;

-- The owner was told about this unmatched deposit (money from an unknown sender).
ALTER TABLE deposits ADD COLUMN notified_at INTEGER;

-- Everything else, by key (at = when):
--   since               notifications first ran (failures and deposits before this are not reported)
--   low:<symbol>        last "hot wallet short" message for a token, low:BNB for the fee balance (at most every 6 h)
--   failed:<id>         a failed withdrawal was reported
--   inflight:<id>       a withdrawal was first seen being paid (reported as stuck after 15 minutes)
--   stuck:<id>          a stuck withdrawal was reported
--   daily:<YYYY-MM-DD>  the daily summary for that day (Asia/Taipei) was sent
CREATE TABLE notify_state (
  key TEXT PRIMARY KEY,
  at INTEGER NOT NULL
);
