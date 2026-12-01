// Test credits (faucet) and the balance ledger.
import type { FaucetResponse, LedgerEntryDTO, LedgerResponse } from '../shared/api-types';
import { isTestnet, LIMITS } from './config';
import { abortIf, batchFailure, ledgerInsert } from './db';
import type { C } from './env';
import { fail } from './errors';
import { usdt } from './util';

/** Testnet only: +100.00 once per cooldown. */
export async function claimFaucet(c: C, accountId: string): Promise<FaucetResponse> {
  if (!isTestnet(c.env)) fail(403, 'FORBIDDEN', '正式上線後開放。');
  const db = c.env.DB;
  const now = c.var.deps.now();
  const nextClaimAt = now + LIMITS.faucetCooldownMs;
  try {
    const results = await db.batch([
      abortIf(db, `EXISTS (SELECT 1 FROM accounts WHERE id = ? AND faucet_next_at > ?)`, accountId, now),
      db
        .prepare(`UPDATE accounts SET balance_cents = balance_cents + ?, faucet_next_at = ? WHERE id = ? RETURNING balance_cents`)
        .bind(LIMITS.faucetCents, nextClaimAt, accountId),
      ledgerInsert(db, accountId, 'faucet', LIMITS.faucetCents, null, now),
    ]);
    const balanceCents = (results[1].results[0] as { balance_cents: number }).balance_cents;
    return { ok: true, balance: usdt(balanceCents), nextClaimAt };
  } catch (e) {
    if (batchFailure(e) !== 'guard') throw e;
    const row = await db.prepare(`SELECT faucet_next_at FROM accounts WHERE id = ?`).bind(accountId).first<{ faucet_next_at: number }>();
    fail(429, 'COOLDOWN', '每小時可以領一次，請稍後再來。', { nextClaimAt: row?.faucet_next_at ?? nextClaimAt });
  }
}

export async function listLedger(c: C, accountId: string): Promise<LedgerResponse> {
  const rawCursor = c.req.query('cursor');
  const cursor = rawCursor && /^\d{1,15}$/.test(rawCursor) ? Number(rawCursor) : null;
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 50));
  // rowid = commit order (ledger rows are never deleted).
  const { results } = await c.env.DB.prepare(
    `SELECT rowid AS seq, id, kind, amount_cents, balance_after_cents, ref, created_at FROM ledger
     WHERE account_id = ?${cursor !== null ? ' AND rowid < ?' : ''} ORDER BY rowid DESC LIMIT ?`,
  )
    .bind(...(cursor !== null ? [accountId, cursor, limit + 1] : [accountId, limit + 1]))
    .all<{ seq: number; id: string; kind: LedgerEntryDTO['kind']; amount_cents: number; balance_after_cents: number; ref: string | null; created_at: number }>();
  const page = results.slice(0, limit);
  return {
    ok: true,
    entries: page.map((r) => ({
      id: r.id,
      kind: r.kind,
      amount: usdt(r.amount_cents),
      balanceAfter: usdt(r.balance_after_cents),
      ref: r.ref,
      createdAt: r.created_at,
    })),
    nextCursor: results.length > limit ? String(page[page.length - 1].seq) : null,
  };
}
