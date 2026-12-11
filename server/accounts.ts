// Account snapshot: lazily expires escrow cards, then reads balance, stats and pending buybacks.
import type { AccountDTO, MeResponse } from '../shared/api-types';
import { configDto, isPaused } from './config';
import type { AccountRow } from './db';
import { accountDto } from './dto';
import type { C } from './env';
import { requestLang } from './i18n';
import { playSummary } from './limits';

export function expireCardsStatement(db: D1Database, accountId: string, now: number): D1PreparedStatement {
  return db
    .prepare(`UPDATE cards SET status = 'expired' WHERE account_id = ? AND status = 'escrow' AND expires_at <= ?`)
    .bind(accountId, now);
}

export async function accountSnapshot(c: C, accountId: string): Promise<AccountDTO> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const [, accountRes, pendingRes] = await db.batch([
    expireCardsStatement(db, accountId, now),
    db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId),
    db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(buyback_cents), 0) AS cents FROM cards
         WHERE account_id = ? AND status = 'escrow' AND expires_at > ?`,
      )
      .bind(accountId, now),
  ]);
  const account = accountRes.results[0] as AccountRow | undefined;
  if (!account) throw new Error(`account ${accountId} missing`);
  const pending = pendingRes.results[0] as { n: number; cents: number };
  const play = await playSummary(db, accountId, now);
  return accountDto(account, { cents: pending.cents, count: pending.n }, play, now, requestLang(c));
}

export async function meResponse(c: C, accountId: string): Promise<MeResponse> {
  const [account, paused] = await Promise.all([accountSnapshot(c, accountId), isPaused(c.env.DB)]);
  return { ok: true, account, config: configDto(c.env, paused, requestLang(c)) };
}
