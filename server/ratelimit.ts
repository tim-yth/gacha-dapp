// Fixed-window rate limits stored in D1 (rate_counters).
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
