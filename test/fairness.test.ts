import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { payoutCents, replay } from '../shared/engine';
import { hashServerSeed } from '../shared/fair';
import { createHarness, crashEngine, flipEngine, handEngine } from './helpers';
import type { Harness } from './helpers';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

describe('fairness', () => {
  it('commits to the server seed, counts nonces and reveals the seed on rotate', async () => {
    const p = h.client();
    await p.boot();
    const f0 = (await p.get('/api/fairness')).body.fairness;
    expect(f0.active).toEqual({ serverSeedHash: expect.stringMatching(/^[0-9a-f]{64}$/), clientSeed: expect.stringMatching(/^[0-9a-f]{16}$/), nonce: 0 });
    expect(f0.revealed).toEqual([]);
    const plays = [];
    for (let i = 0; i < 3; i++) plays.push((await p.post('/api/games/flip/start', { amount: 1, params: { pick: i % 2 } })).body.play);
    expect(plays.map((x) => x.fairness)).toEqual([0, 1, 2].map((nonce) => ({ serverSeedHash: f0.active.serverSeedHash, clientSeed: f0.active.clientSeed, nonce, serverSeed: null })));
    expect((await p.get('/api/fairness')).body.fairness.active.nonce).toBe(3);

    const rotated = await p.post('/api/fairness/rotate');
    const f1 = rotated.body.fairness;
    expect(f1.active.serverSeedHash).not.toBe(f0.active.serverSeedHash);
    expect(f1.active).toMatchObject({ clientSeed: f0.active.clientSeed, nonce: 0 });
    expect(f1.revealed).toEqual([{ serverSeed: expect.any(String), serverSeedHash: f0.active.serverSeedHash, clientSeed: f0.active.clientSeed, nonces: 3, revealedAt: h.clock.now }]);
    expect(hashServerSeed(f1.revealed[0].serverSeed)).toBe(f0.active.serverSeedHash);
    // Old rounds now carry the revealed seed and replay to the same result.
    for (const play of plays) {
      const d = (await p.get(`/api/plays/${play.id}`)).body;
      expect(d.play.fairness.serverSeed).toBe(f1.revealed[0].serverSeed);
      const step = replay(flipEngine, { serverSeed: d.play.fairness.serverSeed, clientSeed: d.play.fairness.clientSeed, nonce: d.play.fairness.nonce }, d.play.params, d.actions);
      expect(step.view).toEqual(d.view);
      expect(step.outcome!.payoutMult * d.play.amount).toBeCloseTo(d.play.payout, 10);
    }
    // Rotating an unused pair doesn't add an empty entry.
    expect((await p.post('/api/fairness/rotate')).body.fairness.revealed).toHaveLength(1);
  });

  it('refuses to rotate or change the client seed while a round is active', async () => {
    const p = h.client();
    await p.boot();
    const s = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
    const before = (await p.get('/api/fairness')).body.fairness;
    for (const r of [await p.post('/api/fairness/rotate'), await p.post('/api/fairness/client-seed', { clientSeed: 'abc' })]) {
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('ROUND_ACTIVE');
      expect(r.body.round.play.id).toBe(s.body.play.id);
    }
    expect((await p.get('/api/fairness')).body.fairness).toEqual(before);
    await p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'stand' } });
    expect((await p.post('/api/fairness/rotate')).status).toBe(200);
  });

  it('a new client seed starts a new pair (old one revealed) and is validated', async () => {
    const p = h.client();
    await p.boot();
    await p.post('/api/games/flip/start', { amount: 1, params: { pick: 1 } });
    const r = await p.post('/api/fairness/client-seed', { clientSeed: '  我的幸運種子 7  ' });
    expect(r.status).toBe(200);
    expect(r.body.fairness.active).toMatchObject({ clientSeed: '我的幸運種子 7', nonce: 0 });
    expect(r.body.fairness.revealed).toHaveLength(1);
    const next = await p.post('/api/games/flip/start', { amount: 1, params: { pick: 1 } });
    expect(next.body.play.fairness).toMatchObject({ clientSeed: '我的幸運種子 7', nonce: 0 });
    for (const bad of ['', '   ', 'x'.repeat(65), 'line\nbreak', 'tab\there', 42, null]) {
      const res = await p.post('/api/fairness/client-seed', { clientSeed: bad });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_INPUT');
    }
    expect((await p.post('/api/fairness/client-seed', { clientSeed: 'x'.repeat(64) })).status).toBe(200);
  });

  it('replay(engine, revealed seeds, params, actions) reproduces multi-step and timed rounds', async () => {
    const p = h.client();
    await p.boot();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      let r = await p.post('/api/games/blackjack/start', { amount: 1, params: {} });
      ids.push(r.body.play.id);
      while (!r.body.done) r = await p.post(`/api/plays/${r.body.play.id}/act`, { action: { type: r.body.view.total >= 15 ? 'stand' : 'hit' } });
    }
    const c = await p.post('/api/games/crash/start', { amount: 1, params: {} });
    ids.push(c.body.play.id);
    h.clock.now += 700;
    await p.post(`/api/plays/${c.body.play.id}/act`, { action: { type: 'cashout', at: 1.65 } });
    await p.post('/api/fairness/rotate');
    for (const id of ids) {
      const d = (await p.get(`/api/plays/${id}`)).body;
      const engine = d.play.game === 'crash' ? crashEngine : handEngine;
      const f = d.play.fairness;
      const step = replay(engine as any, { serverSeed: f.serverSeed, clientSeed: f.clientSeed, nonce: f.nonce }, d.play.params, d.actions);
      expect(step.done).toBe(true);
      expect(step.view).toEqual(d.view);
      expect(payoutCents(Math.round(d.play.amount * 100), step.outcome!.payoutMult) / 100).toBe(d.play.payout);
      expect(step.stakeUnits * d.play.amount).toBe(d.play.stake);
    }
  });
});
