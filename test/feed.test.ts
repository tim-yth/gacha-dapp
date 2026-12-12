// /api/feed/wins: real big wins everywhere; simulated showcase wins on the testnet only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GAME_IDS } from '../shared/catalog';
import { createHarness } from './helpers';
import type { Harness, TestClient } from './helpers';

const play = async (p: TestClient, amount: number, mult: number) => (await p.post('/api/games/dice/start', { amount, params: { mult } })).body;
const NAME = /^(訪客|玩家) \d{4}$|^0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}$/;

async function seedRealWins(h: Harness) {
  const p = h.client();
  const acct = await p.boot();
  // mainnet accounts start at 0: give this one a balance so it can play
  await h.env.DB.prepare('UPDATE accounts SET balance_cents = 100000 WHERE id = ?').bind(acct.id).run();
  const first = await play(p, 1, 7);
  expect(first.ok).toBe(true); // mult 7
  h.clock.now += 1_000;
  await play(p, 30, 2); // payout 60
  h.clock.now += 1_000;
  await play(p, 1, 1.5); // not a big win
  return acct.displayName as string;
}

describe('win feed on mainnet', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({ env: { MODE: 'mainnet' } });
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('returns real wins only', async () => {
    const name = await seedRealWins(h);
    h.clock.now += 120_000;
    const wins = (await h.client().get('/api/feed/wins')).body.wins;
    expect(wins).toEqual([
      { game: 'dice', displayName: name, stake: 30, mult: 2, payout: 60, at: expect.any(Number) },
      { game: 'dice', displayName: name, stake: 1, mult: 7, payout: 7, at: expect.any(Number) },
    ]);
  });
});

describe('win feed on testnet', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({ env: { MODE: 'testnet' } });
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('mixes simulated wins with every real win, sorted by time', async () => {
    const name = await seedRealWins(h);
    h.clock.now += 30_000;
    const now = h.clock.now;
    const wins = (await h.client().get('/api/feed/wins')).body.wins as any[];
    const real = wins.filter((w) => w.displayName === name);
    expect(real.map((w) => [w.stake, w.mult, w.payout])).toEqual([[30, 2, 60], [1, 7, 7]]);
    expect(wins.length).toBeGreaterThan(20);
    for (let i = 1; i < wins.length; i++) expect(wins[i - 1].at).toBeGreaterThanOrEqual(wins[i].at);
    for (const w of wins) {
      expect(Object.keys(w).sort()).toEqual(['at', 'displayName', 'game', 'mult', 'payout', 'stake']);
      expect(GAME_IDS).toContain(w.game);
      expect(w.displayName).toMatch(NAME);
      expect(w.at).toBeLessThanOrEqual(now);
      expect(w.stake).toBeGreaterThanOrEqual(0.1);
      expect(w.stake).toBeLessThanOrEqual(1000);
      expect(w.mult).toBeGreaterThan(1);
      expect(w.payout).toBe(Math.floor(Math.round(w.stake * 100) * w.mult + 1e-6) / 100);
      expect(w.mult >= 5 || w.payout >= 50).toBe(true);
    }
  });

  it('is the same for everyone at the same moment and grows smoothly', async () => {
    const a = (await h.client().get('/api/feed/wins')).body.wins;
    const b = (await h.client().get('/api/feed/wins', undefined)).body.wins;
    expect(b).toEqual(a);
    h.clock.now += 10_000;
    const later = (await h.client().get('/api/feed/wins')).body.wins as any[];
    const fresh = later.filter((w) => w.at > a[0].at);
    expect(fresh.length).toBeGreaterThanOrEqual(3); // one every 1–3 s
    expect(fresh.length).toBeLessThanOrEqual(10);
    expect(later).toEqual(expect.arrayContaining(a.filter((w: any) => w.at > later[later.length - 1].at)));
  });

  it('covers every game over a few minutes, mostly small stakes', async () => {
    const seen = new Set<string>();
    const stakes: number[] = [];
    for (let i = 0; i < 20; i++) {
      h.clock.now += 60_000;
      for (const w of (await h.client().get('/api/feed/wins')).body.wins) {
        seen.add(w.game);
        stakes.push(w.stake);
      }
    }
    expect([...seen].sort()).toEqual([...GAME_IDS].sort());
    const small = stakes.filter((s) => s < 50).length / stakes.length;
    expect(small).toBeGreaterThan(0.4);
    expect(stakes.some((s) => s >= 200)).toBe(true);
  });
});
