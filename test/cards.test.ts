import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, expectLedgerConsistent, row } from './helpers';
import type { Harness, TestClient } from './helpers';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

const HOUR = 3_600_000;
const play = async (p: TestClient, amount: number, mult: number) => (await p.post('/api/games/dice/start', { amount, params: { mult } })).body;

describe('sell back', () => {
  it('is idempotent: a card is credited once even when sold twice at the same time', async () => {
    const p = h.client();
    const acct = await p.boot();
    const { card } = await play(p, 10, 2.5);
    const [a, b] = await Promise.all([p.post('/api/cards/sell', { ids: [card.id] }), p.post('/api/cards/sell', { ids: [card.id] })]);
    expect([a.body.sold, b.body.sold].sort()).toEqual([0, 1]);
    const again = await p.post('/api/cards/sell', { ids: [card.id] });
    expect(again.body).toMatchObject({ ok: true, sold: 0, total: 0, balance: 115 });
    expect(again.body.cards).toEqual([expect.objectContaining({ id: card.id, status: 'sold', soldAt: h.clock.now })]);
    const me = (await p.get('/api/me')).body.account;
    expect(me.balance).toBe(115);
    expect(me.stats).toMatchObject({ wagered: 10, returned: 25, net: 15, pending: 0, pendingCount: 0 });
    const buybacks = (await p.get('/api/wallet/ledger')).body.entries.filter((e: any) => e.kind === 'buyback');
    expect(buybacks).toEqual([expect.objectContaining({ amount: 25, balanceAfter: 115, ref: card.id })]);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('a card still unsold when its 72 hours end is sold back automatically, never lost', async () => {
    const p = h.client();
    const acct = await p.boot();
    const start = h.clock.now;
    const { card } = await play(p, 10, 2);
    const { card: late } = await play(p, 10, 3);
    try {
      h.clock.now = start + 72 * HOUR - 1;
      expect((await p.post('/api/cards/sell', { ids: [card.id] })).body.sold).toBe(1);
      h.clock.now = start + 72 * HOUR;
      // Selling it by hand now: it was already sold back at the end of its window.
      const r = await p.post('/api/cards/sell', { ids: [late.id] });
      expect(r.body).toMatchObject({ sold: 0, total: 0, balance: 130 });
      expect(r.body.cards).toEqual([expect.objectContaining({ id: late.id, status: 'sold', soldAt: late.expiresAt })]);
      expect(await row(h.db, 'SELECT status, sold_at FROM cards WHERE id = ?', late.id)).toEqual({ status: 'sold', sold_at: late.expiresAt });
      expect((await p.get('/api/me')).body.account.stats).toMatchObject({ pending: 0, pendingCount: 0, returned: 50 });
      const buybacks = (await p.get('/api/wallet/ledger')).body.entries.filter((e: any) => e.kind === 'buyback');
      expect(buybacks.map((e: any) => [e.ref, e.amount])).toEqual([[late.id, 30], [card.id, 20]]);
    } finally {
      h.clock.now = start;
    }
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('any read of the account sells back ended cards once; the sweep covers players who never come back', async () => {
    const { sweepExpiredCards } = await import('../server/cards');
    const p = h.client();
    const q = h.client();
    const a = await p.boot();
    const b = await q.boot();
    const start = h.clock.now;
    await play(p, 10, 2);
    await play(q, 5, 4);
    try {
      h.clock.now = start + 72 * HOUR;
      // Two reads at once: credited once.
      const [m1, m2] = await Promise.all([p.get('/api/me'), p.get('/api/cards')]);
      expect(m1.status).toBe(200);
      expect(m2.body.cards[0]).toMatchObject({ status: 'sold' });
      expect((await p.get('/api/me')).body.account.balance).toBe(110);
      // q never comes back: the cron sweep pays them.
      expect(await sweepExpiredCards(h.db, h.clock.now)).toBe(1);
      expect(await sweepExpiredCards(h.db, h.clock.now)).toBe(0);
      expect(await row(h.db, 'SELECT balance_cents FROM accounts WHERE id = ?', b.id)).toEqual({ balance_cents: 11_500 });
    } finally {
      h.clock.now = start;
    }
    await expectLedgerConsistent(h.db, a.id);
    await expectLedgerConsistent(h.db, b.id);
  });

  it('migration 0008 brings back cards that expired under the old rule', async () => {
    const p = h.client();
    const acct = await p.boot();
    const { card } = await play(p, 10, 2);
    await h.db.prepare(`UPDATE cards SET status = 'expired', expires_at = ? WHERE id = ?`).bind(h.clock.now - 1, card.id).run();
    const sql = readFileSync(new URL('../migrations/0008_cards_auto_sell.sql', import.meta.url), 'utf8');
    await h.db.exec(sql.split('\n').filter((l) => !l.startsWith('--')).join(' '));
    expect((await p.get('/api/me')).body.account.balance).toBe(110);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('keep no longer gives up the buyback (old clients)', async () => {
    const p = h.client();
    await p.boot();
    const { card } = await play(p, 10, 2);
    const kept = await p.post('/api/cards/keep', { ids: [card.id] });
    expect(kept.body.cards).toEqual([expect.objectContaining({ id: card.id, status: 'escrow', buyback: 20 })]);
    expect((await p.post('/api/cards/sell', { ids: [card.id] })).body.sold).toBe(1);
    expect((await p.get('/api/me')).body.account.balance).toBe(110);
    expect((await p.post('/api/cards/keep', { ids: [] })).status).toBe(400);
  });

  it('migration 0003 gives cards kept the old way their buyback back', async () => {
    const p = h.client();
    const acct = await p.boot();
    const { card } = await play(p, 10, 2);
    await h.db.prepare(`UPDATE cards SET status = 'kept' WHERE id = ?`).bind(card.id).run();
    const sql = readFileSync(new URL('../migrations/0003_keep_restores_buyback.sql', import.meta.url), 'utf8');
    await h.db.exec(sql.split('\n').filter((l) => !l.startsWith('--')).join(' '));
    expect((await p.post('/api/cards/sell', { ids: [card.id] })).body.sold).toBe(1);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('sell all credits every sellable card with a running ledger', async () => {
    const p = h.client();
    const acct = await p.boot();
    await play(p, 2, 1.5); // 3.00
    await play(p, 4, 2); // 8.00
    const zero = await play(p, 1, 0); // kept automatically
    await play(p, 3, 0.5); // 1.50
    expect(zero.card).toMatchObject({ status: 'kept', buyback: 0, expiresAt: null, rarity: 'N' });
    const r = await p.post('/api/cards/sell', { all: true });
    expect(r.body).toMatchObject({ sold: 3, total: 12.5, balance: 102.5 });
    expect(r.body.cards.every((c: any) => c.status === 'sold')).toBe(true);
    const entries = (await p.get('/api/wallet/ledger')).body.entries;
    expect(entries.filter((e: any) => e.kind === 'buyback').map((e: any) => e.balanceAfter)).toEqual([102.5, 101, 93]);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('validates sell requests', async () => {
    const p = h.client();
    await p.boot();
    expect((await p.post('/api/cards/sell', {})).status).toBe(400);
    expect((await p.post('/api/cards/sell', { ids: 'x' })).status).toBe(400);
    expect((await p.post('/api/cards/sell', { ids: [1, 2] })).status).toBe(400);
    expect((await p.post('/api/cards/sell', { ids: ['does-not-exist'] })).body).toMatchObject({ sold: 0, cards: [] });
    // Someone else's card is never touched.
    const other = h.client();
    await other.boot();
    const { card } = await play(other, 5, 2);
    expect((await p.post('/api/cards/sell', { ids: [card.id] })).body).toMatchObject({ sold: 0, cards: [] });
    expect(await row(h.db, 'SELECT status FROM cards WHERE id = ?', card.id)).toEqual({ status: 'escrow' });
  });
});

describe('collection', () => {
  it('lists cards newest first with status filter and cursor paging, plus a summary', async () => {
    const p = h.client();
    await p.boot();
    const ids: string[] = [];
    for (const mult of [0.6, 1.2, 2.2, 3.5, 0]) {
      ids.push((await play(p, 1, mult)).card.id);
      h.clock.now += 1;
    }
    const page1 = await p.get('/api/cards?limit=2');
    expect(page1.body.cards.map((c: any) => c.id)).toEqual([ids[4], ids[3]]);
    const page2 = await p.get(`/api/cards?limit=2&cursor=${page1.body.nextCursor}`);
    expect(page2.body.cards.map((c: any) => c.id)).toEqual([ids[2], ids[1]]);
    const page3 = await p.get(`/api/cards?limit=2&cursor=${page2.body.nextCursor}`);
    expect(page3.body.cards.map((c: any) => c.id)).toEqual([ids[0]]);
    expect(page3.body.nextCursor).toBeNull();
    expect((await p.get('/api/cards?status=kept')).body.cards.map((c: any) => c.id)).toEqual([ids[4]]);
    expect((await p.get('/api/cards?status=bogus')).status).toBe(400);
    const s = (await p.get('/api/cards/summary')).body;
    expect(s.escrow).toEqual({ count: 4, total: 7.5, nextExpiresAt: expect.any(Number) });
    expect(Object.values(s.owned).reduce((a: number, b) => a + (b as number), 0)).toBe(5);
    expect(s.owned.c13).toBe(1); // the 0x card
  });

  it('win feed lists real big wins only (mult ≥ 5 or payout ≥ 50)', async () => {
    const p = h.client();
    const acct = await p.boot();
    await play(p, 1, 5); // mult 5
    h.clock.now += 1;
    await play(p, 25, 2); // payout 50
    h.clock.now += 1;
    await play(p, 10, 4.9); // neither
    const wins = (await h.client().get('/api/feed/wins')).body.wins;
    const mine = wins.filter((w: any) => w.displayName === acct.displayName);
    expect(mine).toEqual([
      { game: 'dice', displayName: acct.displayName, stake: 25, mult: 2, payout: 50, at: expect.any(Number) },
      { game: 'dice', displayName: acct.displayName, stake: 1, mult: 5, payout: 5, at: expect.any(Number) },
    ]);
  });
});
