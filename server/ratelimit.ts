// Fixed-window rate limits stored in D1.
//   Per account (round requests, money reads and writes): hitAccount, one rate_windows row per account and
//   scope, rewritten in place when a new window starts (migration 0014).
//   Per IP (new guests, sign-ins, wrong admin keys): hit, one rate_counters row per window, old ones deleted now and then.
import { fail } from './errors';

export interface RateRule {
  limit: number;
  windowMs: number;
}

/** Count one request for scope:subject; false when the window's limit is exceeded. */
export async function hit(db: D1Database, scope: string, subject: string, rule: RateRule, now: number): Promise<boolean> {
  const bucket = Math.floor(now / rule.windowMs);
  const row = await db
    .prepare(
      `INSERT INTO rate_counters (key, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count`,
    )
    .bind(`${scope}:${subject}:${bucket}`, (bucket + 1) * rule.windowMs)
    .first<{ count: number }>();
  const count = row?.count ?? 1;
  // Occasional cleanup of finished windows.
  if (count === 1 && Math.random() < 0.05) await db.prepare(`DELETE FROM rate_counters WHERE expires_at < ?`).bind(now).run();
  return count <= rule.limit;
}

export async function enforce(db: D1Database, scope: string, subject: string, rule: RateRule, now: number, message: string): Promise<void> {
  if (!(await hit(db, scope, subject, rule, now))) fail(429, 'RATE_LIMITED', message);
}

/**
 * Same windows and limit as hit(), for an account: its one row per scope starts over when a new window
 * starts, so every request writes exactly one row (D1 bills rows written, index entries included; a new
 * rate_counters key costs three plus its delete later). A request stamped with an earlier window than the
 * stored one (another server's clock a little behind) counts toward the stored window, never resets it.
 */
export async function hitAccount(db: D1Database, scope: string, accountId: string, rule: RateRule, now: number): Promise<boolean> {
  const until = (Math.floor(now / rule.windowMs) + 1) * rule.windowMs;
  const row = await db
    .prepare(
      `INSERT INTO rate_windows (key, until, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET count = CASE WHEN until >= excluded.until THEN count + 1 ELSE 1 END, until = MAX(until, excluded.until)
       RETURNING count`,
    )
    .bind(`${scope}:${accountId}`, until)
    .first<{ count: number }>();
  return (row?.count ?? 1) <= rule.limit;
}

export async function enforceAccount(db: D1Database, scope: string, accountId: string, rule: RateRule, now: number, message: string): Promise<void> {
  if (!(await hitAccount(db, scope, accountId, rule, now))) fail(429, 'RATE_LIMITED', message);
}
