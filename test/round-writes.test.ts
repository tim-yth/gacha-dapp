// Rows written to D1 per player action, measured through the real routes (test/d1-meter.ts).
// The free plan allows 100,000 rows written a day and every index entry written counts as a row,
// so these numbers decide how many rounds a day fit: a change that writes more fails here.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bad } from '../shared/engine';
import type { GameEngine } from '../shared/engine';
import { hit, hitAccount } from '../server/ratelimit';
import { meterD1 } from './d1-meter';
import type { D1Meter } from './d1-meter';
import { createHarness, expectLedgerConsistent, row, T0, TEST_ENGINES } from './helpers';
import type { Harness, TestClient } from './helpers';

interface RaiseState { units: number }

/** Multi-step stand-in that raises the stake mid-round: 'raise' adds a base bet and goes on, 'stop' pays 1.5 per unit. */
const raiseEngine: GameEngine<Record<string, never>, RaiseState, { type: 'raise' | 'stop' }, RaiseState> = {
  id: 'hilo',
  parseParams: () => ({}),
  parseAction(raw) {
    const t = (raw as { type?: unknown } | null)?.type;
    if (t !== 'raise' && t !== 'stop') bad('這個動作目前不能用。');
    return { type: t };
  },
  start: () => ({ state: { units: 1 }, view: { units: 1 }, stakeUnits: 1, done: false }),
  act(_rng, s, a) {
    if (a.type === 'raise') return { state: { units: s.units + 1 }, view: { units: s.units + 1 }, stakeUnits: s.units + 1, done: false };
    return { state: s, view: s, stakeUnits: s.units, done: true, outcome: { payoutMult: 1.5 * s.units, summary: `停 ${s.units}` } };
  },
  maxPayoutMult: () => 10,
};

let h: Harness;
let m: D1Meter;
beforeAll(async () => {
  h = await createHarness({ deps: { engines: { ...TEST_ENGINES, hilo: raiseEngine } }, wrapDb: (db) => (m = meterD1(db)).db });
});
afterAll(async () => {
  await h.dispose();
});

/** Rows written by `fn`, per table (index entries included). */
async function written<T>(fn: () => Promise<T>): Promise<{ result: T; total: number; tables: Record<string, number> }> {
  m.reset();
  const result = await fn();
  const tables: Record<string, number> = {};
  for (const e of m.log) {
    const table = /^(?:INSERT INTO|UPDATE|DELETE FROM)\s+(\w+)/i.exec(e.sql)?.[1] ?? e.sql;
    tables[table] = (tables[table] ?? 0) + e.rows;
  }
  return { result, total: m.total(), tables };
}

/** Next request a second later: well inside the round limit (20 per 10 s). */
function tick<T>(fn: () => Promise<T>): Promise<T> {
  h.clock.now += 1000;
  return fn();
}

async function player(): Promise<{ p: TestClient; id: string }> {
  const p = h.client();
  const acct = await p.boot();
  return { p, id: acct.id };
}

describe('rows written per round', () => {
  it('a single-step round: 19 rows when it pays (the card waits to be sold), 18 when it pays nothing', async () => {
    const { p, id } = await player();
    const win = await written(() => tick(() => p.post('/api/games/dice/start', { amount: 1, params: { mult: 2 } })));
    expect(win.result.status).toBe(200);
    // Before: 22 + the request counter (1, or in a new 10-second window 3 and a delete later); plays/wins were a second accounts update.
    expect(win.tables).toEqual({ rate_windows: 1, seeds: 1, accounts: 1, ledger: 3, plays: 7, cards: 6 });
    expect(win.total).toBe(19);
    const loss = await written(() => tick(() => p.post('/api/games/dice/start', { amount: 1, params: { mult: 0 } })));
    expect(loss.tables).toEqual({ rate_windows: 1, seeds: 1, accounts: 1, ledger: 3, plays: 7, cards: 5 });
    // Real engine, same cost.
    const limbo = await written(() => tick(() => p.post('/api/games/limbo/start', { amount: 1, params: { target: 2 } })));
    expect(limbo.total).toBe(limbo.result.body.card.buyback > 0 ? 19 : 18);
    expect((await p.get('/api/me')).body.account.stats).toMatchObject({ plays: 3, wins: 1 + (limbo.result.body.card.buyback > 1 ? 1 : 0), wagered: 3 });
    await expectLedgerConsistent(h.db, id);
  });

  it('a multi-step round: 13 to start, 2 per step, 11 for the step that settles it', async () => {
    const { p, id } = await player();
    const start = await written(() => tick(() => p.post('/api/games/tower/start', { amount: 1, params: {} })));
    expect(start.tables).toEqual({ rate_windows: 1, seeds: 1, accounts: 1, ledger: 3, plays: 7 });
    const playId = start.result.body.play.id;
    const { traps } = JSON.parse((await row<{ state_json: string }>(h.db, `SELECT state_json FROM plays WHERE id = ?`, playId))!.state_json);
    for (let floor = 0; floor < 3; floor++) {
      const pick = await written(() => tick(() => p.post(`/api/plays/${playId}/act`, { action: { type: 'pick', column: (traps[floor] + 1) % 4 }, step: floor })));
      expect(pick.result.body.done).toBe(false);
      // Before: 3 + the counter: the step also set unchanged columns, so plays_admin and plays_one_active were written again.
      expect(pick.tables).toEqual({ rate_windows: 1, plays: 1 });
    }
    const cashout = await written(() => tick(() => p.post(`/api/plays/${playId}/act`, { action: { type: 'cashout' }, step: 3 })));
    expect(cashout.result.body).toMatchObject({ done: true, play: { status: 'settled', steps: 4, mult: 2.35 }, card: { buyback: 2.35, status: 'escrow' } });
    expect(cashout.tables).toEqual({ rate_windows: 1, plays: 3, accounts: 1, cards: 6 });
    expect(await row(h.db, `SELECT stake_units, stake_cents, status, payout_cents, mult, feed, settled_at FROM plays WHERE id = ?`, playId)).toEqual({
      stake_units: 1, stake_cents: 100, status: 'settled', payout_cents: 235, mult: 2.35, feed: 0, settled_at: h.clock.now,
    });
    expect((await p.get('/api/me')).body.account.stats).toMatchObject({ plays: 1, wins: 1, wagered: 1 });
    await expectLedgerConsistent(h.db, id);
  });

  it('a raise mid-round writes the new stake; a double that settles counts the round in the same account update', async () => {
    const { p, id } = await player();
    const start = await tick(() => p.post('/api/games/hilo/start', { amount: 1 }));
    const playId = start.body.play.id;
    const raise = await written(() => tick(() => p.post(`/api/plays/${playId}/act`, { action: { type: 'raise' }, step: 0 })));
    expect(raise.result.body).toMatchObject({ done: false, balance: 98, play: { stake: 2 } });
    expect(raise.tables).toEqual({ rate_windows: 1, plays: 2, accounts: 1, ledger: 3 });
    expect(await row(h.db, `SELECT stake_units, stake_cents, status, payout_cents, feed FROM plays WHERE id = ?`, playId)).toEqual({
      stake_units: 2, stake_cents: 200, status: 'active', payout_cents: null, feed: 0,
    });
    const stop = await written(() => tick(() => p.post(`/api/plays/${playId}/act`, { action: { type: 'stop' }, step: 1 })));
    expect(stop.result.body).toMatchObject({ done: true, balance: 98, play: { stake: 2, payout: 3, mult: 1.5 }, card: { buyback: 3 } });

    // blackjack test engine: a double that ends the round (stake, plays and wins in one update).
    const s = await tick(() => p.post('/api/games/blackjack/start', { amount: 1 }));
    const dbl = await written(() => tick(() => p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'double' } })));
    expect(dbl.result.status).toBe(200);
    const paid = dbl.result.body.card.buyback > 0;
    // Before: one more (plays and wins were a second update of the same accounts row).
    expect(dbl.tables).toEqual({ rate_windows: 1, plays: 3, accounts: 1, ledger: 3, cards: paid ? 6 : 5 });
    const me = (await p.get('/api/me')).body.account;
    expect(me.stats).toMatchObject({ plays: 2, wins: 1 + (paid ? 1 : 0), wagered: 4 });
    await expectLedgerConsistent(h.db, id);
  });

  it('selling a card back writes 7 rows; reading the account, cards, limits and feed writes none', async () => {
    const { p, id } = await player();
    const { card } = (await tick(() => p.post('/api/games/dice/start', { amount: 1, params: { mult: 3 } }))).body;
    const sell = await written(() => p.post('/api/cards/sell', { ids: [card.id] }));
    expect(sell.result.body).toMatchObject({ sold: 1, balance: 102 });
    expect(sell.tables).toEqual({ cards: 3, accounts: 1, ledger: 3 });
    for (const path of ['/api/me', '/api/cards/summary', '/api/cards?status=escrow', '/api/limits', '/api/plays/active', '/api/feed/wins', '/api/wallet/ledger']) {
      const r = await written(() => p.get(path));
      expect(r.result.status, path).toBe(200);
      expect(r.total, path).toBe(0);
    }
    expect((await written(() => p.post('/api/session'))).total).toBe(0);
    await expectLedgerConsistent(h.db, id);
  });

  it('a new guest writes 19 rows, the 18+ confirmation 2', async () => {
    const p = h.client();
    const boot = await written(() => p.post('/api/session'));
    expect(boot.tables).toEqual({ rate_counters: 3, accounts: 4, ledger: 3, seeds: 5, sessions: 4 });
    const adult = await written(() => p.post('/api/limits/adult'));
    // Before: 3 (an empty row first, then the update).
    expect(adult.tables).toEqual({ play_limits: 2 });
    expect(adult.result.body.limits.adult).toBe(true);
    const at = (await row<{ adult_at: number }>(h.db, `SELECT adult_at FROM play_limits WHERE account_id = ?`, boot.result.body.account.id))!.adult_at;
    expect(at).toBe(h.clock.now);
    h.clock.now += 1000;
    expect((await written(() => p.post('/api/limits/adult'))).total).toBe(1);
    expect((await row<{ adult_at: number }>(h.db, `SELECT adult_at FROM play_limits WHERE account_id = ?`, boot.result.body.account.id))!.adult_at).toBe(at);
  });
});

describe('per-account request limits', () => {
  it('write one row per request and still refuse the 21st round request in 10 seconds', async () => {
    const { p } = await player();
    const start = h.clock.now;
    h.clock.now = Math.ceil(start / 10_000) * 10_000 + 10_000; // start of a window
    try {
      for (let i = 0; i < 20; i++) {
        const r = await written(() => p.post('/api/games/dice/start', { amount: 0.1, params: { mult: 0 } }));
        expect(r.result.status).toBe(200);
        expect(r.tables.rate_windows).toBe(1);
      }
      const refused = await written(() => p.post('/api/games/dice/start', { amount: 0.1, params: { mult: 0 } }));
      expect(refused.result.status).toBe(429);
      expect(refused.result.body.error.code).toBe('RATE_LIMITED');
      expect(refused.tables).toEqual({ rate_windows: 1 });
      h.clock.now += 9_999;
      expect((await p.post('/api/games/dice/start', { amount: 0.1, params: { mult: 0 } })).status).toBe(429);
      h.clock.now += 1;
      const next = await written(() => p.post('/api/games/dice/start', { amount: 0.1, params: { mult: 0 } }));
      expect(next.result.status).toBe(200);
      expect(next.tables.rate_windows).toBe(1);
    } finally {
      h.clock.now = start;
    }
  });

  it('a request stamped with an earlier window counts toward the stored one; before, every window cost 3 rows and a delete', async () => {
    const rule = { limit: 2, windowMs: 10_000 };
    // Before every other window in this file, so hit()'s occasional cleanup finds nothing to delete.
    const t = T0 - 86_400_000;
    const a = await written(() => hitAccount(m.db, 'test', 'acct-1', rule, t));
    expect(a).toMatchObject({ result: true, total: 1 });
    expect(await hitAccount(m.db, 'test', 'acct-1', rule, t - 10_000)).toBe(true); // another server's clock, a window behind
    expect(await row(h.db, `SELECT until, count FROM rate_windows WHERE key = 'test:acct-1'`)).toEqual({ until: t + 10_000, count: 2 });
    expect(await hitAccount(m.db, 'test', 'acct-1', rule, t)).toBe(false);
    const next = await written(() => hitAccount(m.db, 'test', 'acct-1', rule, t + 10_000));
    expect(next).toMatchObject({ result: true, total: 1 });
    expect(await row(h.db, `SELECT until, count FROM rate_windows WHERE key = 'test:acct-1'`)).toEqual({ until: t + 20_000, count: 1 });

    // The per-IP limiter (still rate_counters): a new window is the row, its key index and its expiry index.
    expect((await written(() => hit(m.db, 'test', 'ip-1', rule, t))).total).toBe(3);
    expect((await written(() => hit(m.db, 'test', 'ip-1', rule, t))).total).toBe(1);
    expect((await written(() => m.db.prepare(`DELETE FROM rate_counters WHERE key = ?`).bind(`test:ip-1:${Math.floor(t / 10_000)}`).run())).total).toBe(1);
  });
});

describe('what D1 bills for an update', () => {
  it('an index is written again when its columns are set, even to the value they already have', async () => {
    const { p } = await player();
    const r = await tick(() => p.post('/api/games/tower/start', { amount: 1, params: {} }));
    const playId = r.body.play.id;
    // status is in plays_admin and plays_one_active: both are written again although nothing changed.
    expect((await written(() => m.db.prepare(`UPDATE plays SET status = 'active' WHERE id = ?`).bind(playId).run())).total).toBe(3);
    expect((await written(() => m.db.prepare(`UPDATE plays SET steps = steps WHERE id = ?`).bind(playId).run())).total).toBe(1);
  });
});
