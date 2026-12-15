-- Fewer rows written per request (D1's free plan counts 100,000 rows written a day, and every
-- index entry written counts as a row).
--
-- Per-account request limits (server/ratelimit.ts hitAccount: round start / act / wait, money reads and
-- writes) keep one row per account and scope, started over in place when a new window begins. Before,
-- each window was a new rate_counters row: the row, its primary key index and its expiry index (3 rows),
-- plus 1 more when it was deleted later. Now every request writes exactly 1 row and nothing is cleaned up.
-- WITHOUT ROWID: the table is its own primary key index, so there is no second copy of the key to write.
CREATE TABLE rate_windows (
  key TEXT PRIMARY KEY,          -- scope:account id, e.g. round:0mx4nanfk006xz7b6
  until INTEGER NOT NULL,        -- end of the current window (epoch ms)
  count INTEGER NOT NULL         -- requests in that window so far
) WITHOUT ROWID;
