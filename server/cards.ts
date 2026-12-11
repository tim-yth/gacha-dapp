// Cards: list, summary, sell back (idempotent), and the automatic sell-back when a card's
// 72 hours end (its value always comes back to the balance; nothing expires worthless).
import type { CardDTO, CardStatus, CardSummaryResponse, CardsResponse, SellResponse } from '../shared/api-types';
import type { CardRow } from './db';
import { CARD_COLS } from './db';
import { cardDto } from './dto';
import type { C } from './env';
import { fail } from './errors';
import { newId, timePrefix, usdt } from './util';

/** 'expired' is only on cards from before automatic sell-back (migration 0008 turned them back). */
const STATUSES: readonly CardStatus[] = ['escrow', 'sold', 'kept', 'expired'];
const MAX_IDS = 500;

function parseIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) fail(400, 'BAD_INPUT', '請選擇卡片。');
  if (raw.length > MAX_IDS) fail(400, 'BAD_INPUT', '一次最多 {max} 張。', undefined, { max: MAX_IDS });
  const ids = raw.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64);
  if (ids.length !== raw.length) fail(400, 'BAD_INPUT', '卡片資料不正確。');
  return [...new Set(ids)];
}

/** Ledger rows (kind buyback, one per card, balance_after in id order) for the cards of one sale. */
function saleLedger(db: D1Database, saleRef: string, now: number): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO ledger (id, account_id, kind, amount_cents, balance_after_cents, ref, created_at)
       SELECT ?1 || k.id, k.account_id, 'buyback', k.buyback_cents,
         (SELECT balance_cents FROM accounts WHERE id = k.account_id)
           - (SELECT COALESCE(SUM(k2.buyback_cents), 0) FROM cards k2 WHERE k2.sale_ref = ?2 AND k2.id > k.id),
         k.id, ?3
       FROM cards k WHERE k.sale_ref = ?2 ORDER BY k.id`,
    )
    .bind(timePrefix(now), saleRef, now);
}

/** Credit the cards of one sale to the account (balance and returned). */
function saleCredit(db: D1Database, saleRef: string, accountId: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE accounts SET
         balance_cents = balance_cents + (SELECT COALESCE(SUM(buyback_cents), 0) FROM cards WHERE sale_ref = ?1),
         returned_cents = returned_cents + (SELECT COALESCE(SUM(buyback_cents), 0) FROM cards WHERE sale_ref = ?1)
       WHERE id = ?2 RETURNING balance_cents`,
    )
    .bind(saleRef, accountId);
}

/** Batch statements that sell back, at their buyback price, the account's escrow cards whose window has
 *  ended (sold_at = the moment it ended). A no-op when there are none; safe to run from several requests. */
export function autoSellStatements(db: D1Database, accountId: string, now: number): D1PreparedStatement[] {
  const saleRef = `auto-${newId(now)}`;
  return [
    db
      .prepare(`UPDATE cards SET status = 'sold', sold_at = expires_at, sale_ref = ? WHERE account_id = ? AND status = 'escrow' AND expires_at <= ?`)
      .bind(saleRef, accountId, now),
    db
      .prepare(
        `UPDATE accounts SET
           balance_cents = balance_cents + (SELECT COALESCE(SUM(buyback_cents), 0) FROM cards WHERE sale_ref = ?1),
           returned_cents = returned_cents + (SELECT COALESCE(SUM(buyback_cents), 0) FROM cards WHERE sale_ref = ?1)
         WHERE id = ?2 AND EXISTS (SELECT 1 FROM cards WHERE sale_ref = ?1)`,
      )
      .bind(saleRef, accountId),
    saleLedger(db, saleRef, now),
  ];
}

/** Every account's cards whose window has ended, sold back (cron and the operator report). Returns cards sold. */
export async function sweepExpiredCards(db: D1Database, now: number, limit = 200): Promise<number> {
  const { results } = await db
    .prepare(`SELECT DISTINCT account_id FROM cards WHERE status = 'escrow' AND expires_at <= ? LIMIT ?`)
    .bind(now, limit)
    .all<{ account_id: string }>();
  let sold = 0;
  for (const { account_id } of results) {
    const r = await db.batch(autoSellStatements(db, account_id, now));
    sold += r[0].meta.changes ?? 0;
  }
  return sold;
}

async function cardsByIds(db: D1Database, accountId: string, ids: string[]): Promise<CardRow[]> {
  const { results } = await db
    .prepare(`SELECT ${CARD_COLS} FROM cards WHERE account_id = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY id DESC`)
    .bind(accountId, JSON.stringify(ids))
    .all<CardRow>();
  return results;
}

export async function listCards(c: C, accountId: string): Promise<CardsResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const status = c.req.query('status') || undefined;
  if (status !== undefined && !STATUSES.includes(status as CardStatus)) fail(400, 'BAD_INPUT', '篩選條件不正確。');
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit')) || 200));
  const cursor = c.req.query('cursor') || null;
  const where = ['account_id = ?'];
  const binds: unknown[] = [accountId];
  if (status) {
    where.push('status = ?');
    binds.push(status);
  }
  if (cursor) {
    where.push('id < ?');
    binds.push(cursor);
  }
  const sell = autoSellStatements(db, accountId, now);
  const res = await db.batch([
    ...sell,
    db.prepare(`SELECT ${CARD_COLS} FROM cards WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`).bind(...binds, limit + 1),
  ]);
  const rows = res[sell.length].results as CardRow[];
  const page = rows.slice(0, limit);
  return {
    ok: true,
    cards: page.map((r) => cardDto(r, now)),
    nextCursor: rows.length > limit ? page[page.length - 1].id : null,
  };
}

export async function cardSummary(c: C, accountId: string): Promise<CardSummaryResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const sell = autoSellStatements(db, accountId, now);
  const [owned, escrow] = (await db.batch([
    ...sell,
    db
      .prepare(`SELECT card_id, COUNT(*) AS n FROM cards WHERE account_id = ? AND status IN ('escrow', 'kept', 'expired') GROUP BY card_id`)
      .bind(accountId),
    db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(buyback_cents), 0) AS cents, MIN(expires_at) AS next FROM cards
         WHERE account_id = ? AND status = 'escrow' AND expires_at > ?`,
      )
      .bind(accountId, now),
  ])).slice(sell.length);
  const e = escrow.results[0] as { n: number; cents: number; next: number | null };
  return {
    ok: true,
    owned: Object.fromEntries((owned.results as { card_id: string; n: number }[]).map((r) => [r.card_id, r.n])),
    escrow: { count: e.n, total: usdt(e.cents), nextExpiresAt: e.next ?? null },
  };
}

/**
 * Sell back escrow cards still inside their window (all of them, or the given ids).
 * Idempotent: the status guard means a card is credited at most once. `cards` lists
 * the requested cards (ids) or the sold ones (all), with their current status.
 */
export async function sellCards(c: C, accountId: string, body: Record<string, unknown>): Promise<SellResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const all = body.all === true;
  const ids = all ? null : parseIds(body.ids);
  const saleRef = newId(now);
  const scope = ids ? ` AND id IN (SELECT value FROM json_each(?))` : '';
  const sell = autoSellStatements(db, accountId, now);
  const results = (await db.batch([
    ...sell,
    db
      .prepare(
        `UPDATE cards SET status = 'sold', sold_at = ?, sale_ref = ?
         WHERE account_id = ? AND status = 'escrow' AND expires_at > ?${scope}`,
      )
      .bind(now, saleRef, accountId, now, ...(ids ? [JSON.stringify(ids)] : [])),
    saleCredit(db, saleRef, accountId),
    saleLedger(db, saleRef, now),
    db.prepare(`SELECT ${CARD_COLS} FROM cards WHERE sale_ref = ? ORDER BY id DESC`).bind(saleRef),
  ])).slice(sell.length);
  const balanceCents = (results[1].results[0] as { balance_cents: number }).balance_cents;
  const sold = results[3].results as CardRow[];
  const totalCents = sold.reduce((s, r) => s + r.buyback_cents, 0);
  const shown: CardDTO[] = (ids ? await cardsByIds(db, accountId, ids) : sold).map((r) => cardDto(r, now));
  return { ok: true, sold: sold.length, total: usdt(totalCents), balance: usdt(balanceCents), cards: shown };
}

/**
 * Kept for clients from before 2026-12-11. Keeping a card no longer gives up its
 * buyback (players read 「收藏」 as "put it in my collection"), so this changes
 * nothing and returns the requested cards with their current status.
 */
export async function keepCards(c: C, accountId: string, body: Record<string, unknown>): Promise<CardsResponse> {
  const now = c.var.deps.now();
  const ids = parseIds(body.ids);
  await c.env.DB.batch(autoSellStatements(c.env.DB, accountId, now));
  return { ok: true, cards: (await cardsByIds(c.env.DB, accountId, ids)).map((r) => cardDto(r, now)) };
}
