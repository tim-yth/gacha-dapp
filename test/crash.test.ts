import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crashTimingFrom } from '../server/app';
import { payoutCents, replay } from '../shared/engine';
import * as crashModule from '../shared/games/crash';
import { ENGINES } from '../shared/games/index';
import { createHarness, expectLedgerConsistent, row } from './helpers';
import type { Harness, TestClient } from './helpers';

// Stub curve (helpers.crashTiming): 1.00x + 1.00x per second; msFor(m) = (m − 1) × 1000.
let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

const start = (p: TestClient, params: Record<string, unknown>, amount = 10) => p.post('/api/games/crash/start', { amount, params });

describe('crash timing (stub engine)', () => {
  it('cash-out pays min(client at, server mult) and the crash point stays hidden until done', async () => {
    const p = h.client();
    const acct = await p.boot();

    const a = await start(p, { crash: 3 });
    expect(a.body).toMatchObject({ done: false, view: { target: null }, play: { createdAt: h.clock.now }, serverNow: h.clock.now });
    expect(JSON.stringify(a.body)).not.toContain('crashPoint');
    expect(JSON.stringify((await p.get('/api/plays/active')).body)).not.toContain('crashPoint');
    expect(JSON.stringify((await p.get(`/api/plays/${a.body.play.id}`)).body)).not.toContain('crashPoint');
    h.clock.now += 1500; // server mult 2.50
    const ra = await p.post(`/api/plays/${a.body.play.id}/act`, { action: { type: 'cashout', at: 1.4 } });
    expect(ra.body).toMatchObject({ done: true, play: { payout: 14, mult: 1.4 }, view: { crashPoint: 3, cashedAt: 1.4 } });
    expect((await p.get(`/api/plays/${a.body.play.id}`)).body.actions).toEqual([{ type: 'cashout', at: 1.4 }]);

    const b = await start(p, { crash: 3 });
    h.clock.now += 1500;
    const rb = await p.post(`/api/plays/${b.body.play.id}/act`, { action: { type: 'cashout', at: 2.9 } });
    expect(rb.body.play).toMatchObject({ payout: 25, mult: 2.5 }); // capped at the server's 2.50x

    const c = await start(p, { crash: 3 });
    h.clock.now += 1234;
    const rc = await p.post(`/api/plays/${c.body.play.id}/act`, { action: { type: 'cashout' } });
    expect(rc.body.play).toMatchObject({ payout: 22.3, mult: 2.23 });
    expect((await p.get(`/api/plays/${c.body.play.id}`)).body.actions).toEqual([{ type: 'cashout', at: 2.23 }]);

    const d = await start(p, { crash: 3 });
    for (const action of [{ type: 'cashout', at: 'x' }, { type: 'cashout', at: 0.5 }, { type: 'end' }, { type: 'jump' }]) {
      const r = await p.post(`/api/plays/${d.body.play.id}/act`, { action });
      expect(r.status).toBe(400);
    }
    expect((await p.get('/api/plays/active?game=crash')).body.rounds).toHaveLength(1);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('a cash-out that arrives after the crash settles the round as lost (200, done)', async () => {
    const p = h.client();
    await p.boot();
    const s = await start(p, { crash: 3 });
    h.clock.now += 2500;
    const r = await p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'cashout', at: 2.4 } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ done: true, play: { payout: 0, mult: 0 }, view: { crashPoint: 3, cashedAt: null } });
    expect((await p.get(`/api/plays/${s.body.play.id}`)).body.actions).toEqual([{ type: 'end' }]);
    // Asking again just returns the result.
    expect((await p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'cashout' } })).body.done).toBe(true);
  });

  it('wait resolves at the auto-collect target time', async () => {
    const p = h.client();
    await p.boot();
    const s = await start(p, { target: 2, crash: 3 });
    const t0 = h.clock.now;
    const w = await p.get(`/api/plays/${s.body.play.id}/wait`);
    expect(h.clock.now).toBe(t0 + 1000);
    expect(w.body).toMatchObject({ done: true, play: { payout: 20, mult: 2 }, view: { crashPoint: 3, cashedAt: 2 } });
    expect(w.body.card).toMatchObject({ buyback: 20, rarity: 'SSR', status: 'escrow' });
    expect((await p.get(`/api/plays/${s.body.play.id}`)).body.actions).toEqual([{ type: 'end' }]);
  });

  it('wait resolves at the crash time (no target, or target above the crash point)', async () => {
    const p = h.client();
    await p.boot();
    const s = await start(p, { crash: 1.5 });
    const t0 = h.clock.now;
    const w = await p.get(`/api/plays/${s.body.play.id}/wait`);
    expect(h.clock.now).toBe(t0 + 500);
    expect(w.body).toMatchObject({ done: true, play: { payout: 0 }, view: { crashPoint: 1.5, cashedAt: null } });
    expect(w.body.card).toMatchObject({ buyback: 0, status: 'kept' });

    const s2 = await start(p, { target: 4, crash: 2 });
    const t1 = h.clock.now;
    const w2 = await p.get(`/api/plays/${s2.body.play.id}/wait`);
    expect(h.clock.now).toBe(t1 + 1000);
    expect(w2.body.play.payout).toBe(0);
  });

  it('wait gives up after its budget and returns the still-active round', async () => {
    const p = h.client();
    await p.boot();
    const s = await start(p, { crash: 100 }, 1); // crashes at 99 s
    const t0 = h.clock.now;
    const first = await p.get(`/api/plays/${s.body.play.id}/wait`);
    expect(h.clock.now).toBe(t0 + 55_000);
    expect(first.body.done).toBe(false);
    expect(JSON.stringify(first.body)).not.toContain('crashPoint');
    const second = await p.get(`/api/plays/${s.body.play.id}/wait`);
    expect(h.clock.now).toBe(t0 + 99_000);
    expect(second.body).toMatchObject({ done: true, view: { crashPoint: 100 } });
  });

  it('a cash-out made while another request waits ends the wait with the cash-out result', async () => {
    const p = h.client();
    await p.boot();
    const s = await start(p, { crash: 50 });
    h.clock.now += 500;
    const waiting = p.get(`/api/plays/${s.body.play.id}/wait`);
    const cash = await p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'cashout', at: 1.5 } });
    const w = await waiting;
    expect(cash.body.play.payout).toBe(15);
    expect(w.body).toMatchObject({ done: true, play: { payout: 15 } });
    expect(await row(h.db, 'SELECT COUNT(*) AS n FROM cards WHERE play_id = ?', s.body.play.id)).toEqual({ n: 1 });
  });

  it('settles lazily once the end time has passed (me, active list, history, next start)', async () => {
    const p = h.client();
    const acct = await p.boot();
    const lost = await start(p, { crash: 1.2 });
    h.clock.now += 5000;
    const me = (await p.get('/api/me')).body.account;
    expect(me.stats.plays).toBe(1);
    expect(await row(h.db, 'SELECT status, payout_cents FROM plays WHERE id = ?', lost.body.play.id)).toEqual({ status: 'settled', payout_cents: 0 });

    const won = await start(p, { target: 1.1, crash: 5 });
    h.clock.now += 5000;
    expect((await p.get('/api/plays/active')).body.rounds).toEqual([]);
    const detail = (await p.get(`/api/plays/${won.body.play.id}`)).body;
    expect(detail.play).toMatchObject({ status: 'settled', payout: 11 });
    expect(detail.card).toMatchObject({ buyback: 11, status: 'escrow' });

    const third = await start(p, { crash: 2 });
    h.clock.now += 3000;
    const next = await start(p, { crash: 2 }); // the due round is settled first, not ROUND_ACTIVE
    expect(next.status).toBe(200);
    expect((await p.get(`/api/plays/${third.body.play.id}`)).body.play.status).toBe('settled');
    expect((await p.get('/api/plays?game=crash')).body.plays.map((x: any) => x.status)).toEqual(['active', 'settled', 'settled', 'settled']);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('an instant crash (1.00x) is over in the start response', async () => {
    const p = h.client();
    await p.boot();
    const s = await start(p, { target: 1.01, crash: 1 });
    expect(s.body).toMatchObject({ done: true, play: { status: 'settled', payout: 0 }, view: { crashPoint: 1 } });
  });

  it('refuses a second crash round while one is flying', async () => {
    const p = h.client();
    await p.boot();
    const s = await start(p, { crash: 9 });
    const again = await start(p, { crash: 9 });
    expect(again.status).toBe(409);
    expect(again.body.round.play.id).toBe(s.body.play.id);
    expect(JSON.stringify(again.body)).not.toContain('crashPoint');
  });
});

describe('crash timing (real engine)', () => {
  it('times rounds with crashMultAt / crashMsFor and replays from revealed seeds', async () => {
    const timing = crashTimingFrom(crashModule);
    expect(timing).not.toBeNull();
    const r = await createHarness({ deps: { engines: ENGINES, crash: timing } });
    try {
      const p = r.client();
      await p.boot();
      const ids: string[] = [];
      for (let i = 0; i < 6; i++) {
        const s = await p.post('/api/games/crash/start', { amount: 2, params: { target: 1.5 } });
        expect(s.status).toBe(200);
        ids.push(s.body.play.id);
        if (s.body.done) continue; // blew up at lift-off
        const t0 = r.clock.now;
        const w = await p.get(`/api/plays/${s.body.play.id}/wait`);
        const cp = w.body.view.crashPoint;
        if (cp > 1.5) {
          expect(w.body.play.payout).toBe(3);
          expect(r.clock.now - t0).toBe(crashModule.crashMsFor(1.5));
        } else {
          expect(w.body.play.payout).toBe(0);
          expect(r.clock.now - t0).toBe(crashModule.crashMsFor(cp));
        }
      }
      // Manual cash-out at the server's multiplier.
      const m = await p.post('/api/games/crash/start', { amount: 2, params: {} });
      ids.push(m.body.play.id);
      if (!m.body.done) {
        r.clock.now += 1000;
        const c = await p.post(`/api/plays/${m.body.play.id}/act`, { action: { type: 'cashout' } });
        const at = crashModule.crashMultAt(1000);
        expect(c.body.play.payout).toBe(c.body.view.crashPoint > at ? payoutCents(200, at) / 100 : 0);
      }
      await p.post('/api/fairness/rotate');
      for (const id of ids) {
        const d = (await p.get(`/api/plays/${id}`)).body;
        const f = d.play.fairness;
        const step = replay(ENGINES.crash, { serverSeed: f.serverSeed, clientSeed: f.clientSeed, nonce: f.nonce }, d.play.params, d.actions);
        expect(step.done).toBe(true);
        expect(step.view).toEqual(d.view);
        expect(payoutCents(Math.round(d.play.amount * 100), step.outcome!.payoutMult) / 100).toBe(d.play.payout);
      }
    } finally {
      await r.dispose();
    }
  });
});
