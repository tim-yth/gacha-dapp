import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { cardForMult, tierForMult } from '../shared/cards';
import { notImplemented, replay } from '../shared/engine';
import { createHarness, expectLedgerConsistent, handEngine, row, TEST_ENGINES } from './helpers';
import type { Harness, TestClient } from './helpers';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

const fixed = (p: TestClient, amount: number, mult: number) => p.post('/api/games/dice/start', { amount, params: { mult } });

describe('single-step rounds', () => {
  it('charges the stake, settles and mints a card with buyback = amount × payoutMult', async () => {
    const p = h.client();
    const acct = await p.boot();
    const cases: [number, number, number, string][] = [
      // amount, payoutMult, expected buyback, status
      [10, 2.5, 25, 'escrow'],
      [3.33, 1.5, 4.99, 'escrow'], // 333 × 1.5 = 499.5 → 499 cents (rounded down)
      [1, 0, 0, 'kept'],
      [0.1, 0.4, 0.04, 'escrow'],
      [2, 10, 20, 'escrow'],
      [5, 1, 5, 'escrow'],
    ];
    let balance = 100;
    let nonce = 0;
    for (const [amount, payoutMult, buyback, status] of cases) {
      const r = await fixed(p, amount, payoutMult);
      expect(r.status).toBe(200);
      balance = Math.round((balance - amount) * 100) / 100;
      const mult = Math.round((buyback / amount) * 100) / 100;
      expect(r.body).toMatchObject({ ok: true, done: true, balance, serverNow: h.clock.now });
      expect(r.body.play).toMatchObject({
        game: 'dice', amount, stake: amount, params: { mult: payoutMult }, status: 'settled', mult, payout: buyback,
        summary: `固定 ${payoutMult}`, createdAt: h.clock.now, settledAt: h.clock.now,
        fairness: { nonce: nonce++, serverSeed: null },
      });
      expect(r.body.card).toMatchObject({
        cardId: cardForMult(mult).id, rarity: tierForMult(mult), buyback, status, playId: r.body.play.id, game: 'dice', stake: amount, mult,
        obtainedAt: h.clock.now, expiresAt: status === 'escrow' ? h.clock.now + 72 * 3_600_000 : null, soldAt: null,
      });
    }
    const me = (await p.get('/api/me')).body.account;
    expect(me.balance).toBe(balance);
    expect(me.stats).toMatchObject({ wagered: 21.43, returned: 0, net: -21.43, plays: 6, wins: 3, pendingCount: 5, pending: 55.03 });
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('rounds payouts down to the cent so tiny bets cannot gain from rounding', async () => {
    const p = h.client();
    const acct = await p.boot();
    // 10 × 1.05 = 10.5 → 10 cents (rounding to nearest made this bet pay 11 cents at a 94.3% win chance).
    for (const [amount, payoutMult, payout] of [[0.1, 1.05, 0.1], [0.11, 1.5, 0.16], [0.19, 1.99, 0.37], [0.1, 1.09, 0.1]]) {
      const r = await fixed(p, amount, payoutMult);
      expect(r.body.play.payout).toBe(payout);
      expect(r.body.card.buyback).toBe(payout);
    }
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('validates amount, params and the max payout', async () => {
    const p = h.client();
    await p.boot();
    const bad = async (body: unknown, status: number, code: string, message?: string) => {
      const r = await p.post('/api/games/dice/start', body);
      expect(r.status).toBe(status);
      expect(r.body.error.code).toBe(code);
      if (message) expect(r.body.error.message).toBe(message);
    };
    await bad({ amount: 0.09, params: { mult: 1 } }, 400, 'LIMIT', '每局金額最少 0.10 USDT。');
    await bad({ amount: 1000.01, params: { mult: 1 } }, 400, 'LIMIT', '每局金額最多 1,000.00 USDT。');
    await bad({ amount: 0.105, params: { mult: 1 } }, 400, 'BAD_INPUT');
    await bad({ amount: '5', params: { mult: 1 } }, 400, 'BAD_INPUT');
    await bad({ amount: 1, params: { mult: -1 } }, 400, 'BAD_INPUT', '倍率不正確。');
    // Payout cap (testnet 1,000,000.00): tell the largest amount that fits, or refuse when even the minimum doesn't.
    await bad({ amount: 20, params: { mult: 100_000 } }, 400, 'LIMIT', '這個玩法單局最高可下 10.00 USDT。');
    await bad({ amount: 1000, params: { mult: 1234 } }, 400, 'LIMIT', '這個玩法單局最高可下 810.37 USDT。');
    await bad({ amount: 0.1, params: { mult: 20_000_000 } }, 400, 'LIMIT', '這個金額的最高回購超過單局上限，請調低金額。');
    expect((await p.post('/api/games/nope/start', { amount: 1 })).status).toBe(404);
    expect((await h.client().post('/api/games/dice/start', { amount: 1, params: { mult: 1 } })).status).toBe(401);
    // Nothing was charged and no nonce consumed.
    const me = (await p.get('/api/me')).body.account;
    expect(me.balance).toBe(100);
    expect((await p.get('/api/fairness')).body.fairness.active.nonce).toBe(0);
    // Exactly at the cap is fine: 10.00 × 100,000x = 1,000,000.00.
    const atCap = await p.post('/api/games/dice/start', { amount: 10, params: { mult: 100_000 } });
    expect(atCap.status).toBe(200);
    expect(atCap.body.card).toMatchObject({ buyback: 1_000_000, rarity: 'UR' });
  });

  it('refuses insufficient funds without charging or consuming a nonce', async () => {
    const p = h.client();
    await p.boot();
    const r = await fixed(p, 100.01, 1);
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect((await fixed(p, 100, 0)).status).toBe(200);
    expect((await fixed(p, 0.1, 1)).status).toBe(402);
    expect((await p.get('/api/me')).body.account.balance).toBe(0);
    expect((await p.get('/api/fairness')).body.fairness.active.nonce).toBe(1);
  });

  it('concurrent starts cannot overdraft', async () => {
    const p = h.client();
    const acct = await p.boot();
    const two = await Promise.all([fixed(p, 60, 0), fixed(p, 60, 0)]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 402]);
    const five = await Promise.all(Array.from({ length: 5 }, () => fixed(p, 10, 0)));
    expect(five.filter((r) => r.status === 200)).toHaveLength(4);
    expect(five.filter((r) => r.status === 402)).toHaveLength(1);
    expect((await p.get('/api/me')).body.account.balance).toBe(0);
    const nonces = await h.db.prepare('SELECT nonce FROM plays WHERE account_id = ? ORDER BY nonce').bind(acct.id).all<{ nonce: number }>();
    expect(nonces.results.map((x) => x.nonce)).toEqual([0, 1, 2, 3, 4]);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('maps placeholder engines to 503 NOT_READY', async () => {
    const app = createApp({ engines: { ...TEST_ENGINES, slot: notImplemented('slot') }, now: () => h.clock.now });
    const boot = await app.request('/api/session', { method: 'POST', headers: { 'cf-connecting-ip': '198.51.100.1' } }, h.env);
    const cookie = /sb_session=[0-9a-f]{64}/.exec(boot.headers.get('set-cookie')!)![0];
    const r = await app.request('/api/games/slot/start', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ amount: 1, params: {} }) }, h.env);
    expect(r.status).toBe(503);
    expect(((await r.json()) as any).error).toEqual({ code: 'NOT_READY', message: '這款遊戲還在準備中。' });
  });

  it('rate limits round requests per account (20 per 10 s)', async () => {
    const p = h.client();
    await p.boot();
    const start = h.clock.now;
    h.clock.now = Math.ceil(start / 10_000) * 10_000; // start of a window
    try {
      for (let i = 0; i < 20; i++) expect((await fixed(p, 0.1, 1)).status).toBe(200);
      const r = await fixed(p, 0.1, 1);
      expect(r.status).toBe(429);
      expect(r.body.error.code).toBe('RATE_LIMITED');
      h.clock.now += 10_000;
      expect((await fixed(p, 0.1, 1)).status).toBe(200);
    } finally {
      h.clock.now = start;
    }
  });
});

describe('multi-step rounds', () => {
  it('starts active, refuses a second start of the same game (ROUND_ACTIVE + round), resumes and settles once', async () => {
    const p = h.client();
    const acct = await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 5, params: {} });
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ done: false, card: null, balance: 95, play: { status: 'active', mult: null, payout: null, summary: null } });
    const id = s.body.play.id;

    const again = await p.post('/api/games/blackjack/start', { amount: 5, params: {} });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ROUND_ACTIVE');
    expect(again.body.round.play.id).toBe(id);
    expect(again.body.round.view).toEqual(s.body.view);
    // Another game is fine meanwhile.
    expect((await fixed(p, 1, 1)).status).toBe(200);

    const active = await p.get('/api/plays/active?game=blackjack');
    expect(active.body.rounds.map((r: any) => r.play.id)).toEqual([id]);

    let r = s;
    while (!r.body.done) r = await p.post(`/api/plays/${id}/act`, { action: { type: r.body.view.total >= 17 ? 'stand' : 'hit' } });
    expect(r.status).toBe(200);
    expect(r.body.card.playId).toBe(id);
    const over = await p.post(`/api/plays/${id}/act`, { action: { type: 'stand' } });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('ROUND_OVER');
    expect(over.body.round.play.id).toBe(id);
    expect(await row(h.db, 'SELECT COUNT(*) AS n FROM cards WHERE play_id = ?', id)).toEqual({ n: 1 });
    expect((await p.get('/api/plays/active')).body.rounds).toEqual([]);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('a double charges the difference (stakeUnits 1 → 2)', async () => {
    const p = h.client();
    const acct = await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 10, params: {} });
    const d = await p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'double' } });
    expect(d.status).toBe(200);
    const win = d.body.view.result === 'win';
    expect(d.body).toMatchObject({ done: true, balance: 80, play: { amount: 10, stake: 20, payout: win ? 40 : 0, mult: win ? 2 : 0 } });
    expect(d.body.card).toMatchObject({ buyback: win ? 40 : 0, stake: 20, mult: win ? 2 : 0, rarity: win ? 'SSR' : 'N' });
    expect((await p.get('/api/me')).body.account.stats).toMatchObject({ wagered: 20, plays: 1, wins: win ? 1 : 0 });
    const ledger = (await p.get('/api/wallet/ledger')).body.entries;
    expect(ledger.filter((e: any) => e.kind === 'bet').map((e: any) => e.amount)).toEqual([-10, -10]);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('a double the balance cannot cover is refused without changing the round', async () => {
    const p = h.client();
    const acct = await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 60, params: {} });
    const id = s.body.play.id;
    const before = await row(h.db, 'SELECT steps, stake_cents, rng_cursor, state_json, actions_json FROM plays WHERE id = ?', id);
    const d = await p.post(`/api/plays/${id}/act`, { action: { type: 'double' } });
    expect(d.status).toBe(402);
    expect(d.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await row(h.db, 'SELECT steps, stake_cents, rng_cursor, state_json, actions_json FROM plays WHERE id = ?', id)).toEqual(before);
    expect((await p.get('/api/me')).body.account.balance).toBe(40);
    // Top up, then the same double goes through and matches a clean replay (no rng consumed by the refusal).
    expect((await p.post('/api/wallet/faucet')).status).toBe(200);
    const ok = await p.post(`/api/plays/${id}/act`, { action: { type: 'double' } });
    expect(ok.status).toBe(200);
    expect(ok.body.balance).toBe(80);
    await p.post('/api/fairness/rotate');
    const detail = (await p.get(`/api/plays/${id}`)).body;
    const f = detail.play.fairness;
    const rerun = replay(handEngine, { serverSeed: f.serverSeed, clientSeed: f.clientSeed, nonce: f.nonce }, detail.play.params, detail.actions);
    expect(detail.actions).toEqual([{ type: 'double' }]);
    expect(rerun.view).toEqual(detail.view);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('an action based on an older step is refused with the current round', async () => {
    const p = h.client();
    const acct = await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
    const id = s.body.play.id;
    expect(s.body.play.steps).toBe(0);
    const hit = await p.post(`/api/plays/${id}/act`, { action: { type: 'hit' }, step: 0 });
    expect(hit.status).toBe(200);
    if (hit.body.done) return; // busted on the first hit: nothing left to test with this deal
    expect(hit.body.play.steps).toBe(1);
    // the same tap again (its answer was lost): the round is at step 1 now
    const before = await row(h.db, 'SELECT steps, stake_cents, state_json, actions_json FROM plays WHERE id = ?', id);
    const again = await p.post(`/api/plays/${id}/act`, { action: { type: 'hit' }, step: 0 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ROUND_CHANGED');
    expect(again.body.round.play).toMatchObject({ id, steps: 1 });
    expect(again.body.round.view).toEqual(hit.body.view);
    expect(await row(h.db, 'SELECT steps, stake_cents, state_json, actions_json FROM plays WHERE id = ?', id)).toEqual(before);
    // the right step, or no step at all (pages from before this check), still work
    expect((await p.post(`/api/plays/${id}/act`, { action: { type: 'stand' }, step: 1 })).status).toBe(200);
    const over = await p.post(`/api/plays/${id}/act`, { action: { type: 'stand' }, step: 2 });
    expect([over.status, over.body.error.code]).toEqual([409, 'ROUND_OVER']);
    expect((await p.post(`/api/plays/${id}/act`, { action: { type: 'stand' }, step: -1 })).status).toBe(400);
    const s2 = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
    expect((await p.post(`/api/plays/${s2.body.play.id}/act`, { action: { type: 'stand' }, step: 'x' })).status).toBe(400);
    expect((await p.post(`/api/plays/${s2.body.play.id}/act`, { action: { type: 'stand' } })).status).toBe(200);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('concurrent actions are applied one at a time', async () => {
    const p = h.client();
    await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
    const id = s.body.play.id;
    const both = await Promise.all([p.post(`/api/plays/${id}/act`, { action: { type: 'stand' } }), p.post(`/api/plays/${id}/act`, { action: { type: 'stand' } })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await row(h.db, 'SELECT COUNT(*) AS n FROM cards WHERE play_id = ?', id)).toEqual({ n: 1 });
    expect(await row(h.db, 'SELECT steps FROM plays WHERE id = ?', id)).toEqual({ steps: 1 });
  });

  it('rejects invalid actions and other accounts', async () => {
    const p = h.client();
    await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
    const id = s.body.play.id;
    const badAction = await p.post(`/api/plays/${id}/act`, { action: { type: 'split' } });
    expect(badAction.status).toBe(400);
    expect(badAction.body.error).toEqual({ code: 'BAD_INPUT', message: '這個動作目前不能用。' });
    const other = h.client();
    await other.boot();
    expect((await other.post(`/api/plays/${id}/act`, { action: { type: 'stand' } })).status).toBe(404);
    expect((await other.get(`/api/plays/${id}`)).status).toBe(404);
    expect((await p.post('/api/plays/nope/act', { action: { type: 'stand' } })).status).toBe(404);
  });

  it('never sends hidden state or the unrevealed server seed', async () => {
    const p = h.client();
    const acct = await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
    const seed = await row<{ server_seed: string }>(h.db, `SELECT server_seed FROM seeds WHERE account_id = ? AND status = 'active'`, acct.id);
    const texts = [
      JSON.stringify(s.body),
      JSON.stringify((await p.get('/api/plays/active')).body),
      JSON.stringify((await p.get(`/api/plays/${s.body.play.id}`)).body),
      JSON.stringify((await p.get('/api/plays')).body),
      JSON.stringify((await p.get('/api/fairness')).body),
      JSON.stringify((await p.get('/api/me')).body),
    ];
    for (const t of texts) {
      expect(t).not.toContain(seed!.server_seed);
      expect(t).not.toContain('state_json');
      expect(t).not.toContain('rng_cursor');
    }
  });
});

describe('operator switches', () => {
  it('pause blocks new rounds but not actions or sell-backs', async () => {
    const p = h.client();
    await p.boot();
    const card = (await fixed(p, 10, 2)).body.card;
    const bj = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
    const key = { 'x-admin-key': h.env.ADMIN_KEY! };
    expect((await p.post('/api/admin/pause', { paused: true }, key)).body).toEqual({ ok: true, paused: true });
    try {
      const r = await fixed(p, 1, 1);
      expect(r.status).toBe(503);
      expect(r.body.error).toEqual({ code: 'PAUSED', message: '目前暫停開局，請稍後再來。' });
      expect((await p.get('/api/config')).body.config.paused).toBe(true);
      expect((await p.post(`/api/plays/${bj.body.play.id}/act`, { action: { type: 'stand' } })).status).toBe(200);
      const sold = await p.post('/api/cards/sell', { ids: [card.id] });
      expect(sold.body).toMatchObject({ sold: 1, total: 20 });
    } finally {
      await p.post('/api/admin/pause', { paused: false }, key);
    }
    expect((await fixed(p, 1, 1)).status).toBe(200);
    const audit = await h.db.prepare(`SELECT action, detail_json FROM audit_logs ORDER BY id`).all();
    expect(audit.results.map((x: any) => x.action)).toEqual(['pause', 'pause']);
  });

  it('GEO_BLOCK=enforce refuses start/act/sell for listed countries; log records the country', async () => {
    const g = await createHarness({ env: { GEO_BLOCK: 'enforce' } });
    try {
      const us = { 'cf-ipcountry': 'US' };
      const p = g.client();
      const a = (await p.post('/api/session', {}, us)).body.account;
      await p.adult();
      expect(await row(g.db, 'SELECT country FROM accounts WHERE id = ?', a.id)).toEqual({ country: 'US' });
      const start = await p.post('/api/games/dice/start', { amount: 1, params: { mult: 2 } }, us);
      expect(start.status).toBe(451);
      expect(start.body.error.code).toBe('GEO_BLOCKED');
      expect((await p.get('/api/me', us)).status).toBe(200);
      // From an allowed country the account can play; selling from a blocked one is refused.
      const jp = { 'cf-ipcountry': 'JP' };
      const ok = await p.post('/api/games/dice/start', { amount: 1, params: { mult: 2 } }, jp);
      expect(ok.status).toBe(200);
      expect((await p.post('/api/cards/sell', { ids: [ok.body.card.id] }, us)).status).toBe(451);
      expect((await p.post('/api/plays/x/act', { action: {} }, us)).status).toBe(451);
      expect((await p.post('/api/cards/sell', { ids: [ok.body.card.id] }, jp)).body.sold).toBe(1);
    } finally {
      await g.dispose();
    }
    const l = await createHarness({ env: { GEO_BLOCK: 'log' } });
    try {
      const p = l.client();
      const a = (await p.post('/api/session', {}, { 'cf-ipcountry': 'TW' })).body.account;
      await p.adult();
      expect((await p.post('/api/games/dice/start', { amount: 1, params: { mult: 2 } }, { 'cf-ipcountry': 'TW' })).status).toBe(200);
      await p.get('/api/me', { 'cf-ipcountry': 'JP' });
      expect(await row(l.db, 'SELECT country FROM accounts WHERE id = ?', a.id)).toEqual({ country: 'JP' });
    } finally {
      await l.dispose();
    }
  });
});
