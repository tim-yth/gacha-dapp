import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { MINES_CAP, MINES_OPTIONS, MINES_TILES, engine, minesMultiplier, minesSurvival, rtpCases } from './mines';
import type { MinesState } from './mines';

const isBad = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof EngineError && e.code === 'BAD_INPUT';
  }
  return false;
};
// Legacy src/data.ts minesMult, verbatim.
function legacyMinesMult(mines: number, cleared: number): number {
  const comb = (n: number, k: number): number => {
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
    return r;
  };
  const p = comb(25 - mines, cleared) / comb(25, cleared);
  return Math.min(10, Math.round((0.99 / p) * 100) / 100);
}
const board = (spots: number[], revealed: number[] = []): MinesState => ({ mines: spots.length as 3 | 5 | 10, spots, revealed });

describe('mines math', () => {
  it('multiplier table matches legacy for every mine count and tile count', () => {
    for (const m of MINES_OPTIONS) for (let k = 1; k <= MINES_TILES - m; k++) expect(minesMultiplier(m, k)).toBe(legacyMinesMult(m, k));
    expect(minesMultiplier(3, 1)).toBe(1.13);
    expect(minesMultiplier(5, 3)).toBe(2);
    expect(minesMultiplier(10, 4)).toBe(9.17);
    expect(minesMultiplier(3, 22)).toBe(MINES_CAP);
    expect(minesMultiplier(3, 0)).toBe(1);
  });

  it('exact EV of collecting after any number of tiles is at most 0.9944', () => {
    let max = 0;
    for (const m of MINES_OPTIONS) for (let k = 1; k <= MINES_TILES - m; k++) max = Math.max(max, minesSurvival(m, k) * minesMultiplier(m, k));
    expect(max).toBeCloseTo(0.9944, 4);
    expect(max).toBeLessThan(1);
  });
});

describe('mines engine', () => {
  it('validates params and actions', () => {
    expect(engine.parseParams({ mines: 5 })).toEqual({ mines: 5 });
    for (const bad of [{}, { mines: 4 }, { mines: '3' }, null]) expect(isBad(() => engine.parseParams(bad))).toBe(true);
    expect(engine.parseAction!({ type: 'reveal', index: 24 })).toEqual({ type: 'reveal', index: 24 });
    expect(engine.parseAction!({ type: 'cashout' })).toEqual({ type: 'cashout' });
    for (const bad of [{ type: 'reveal', index: 25 }, { type: 'reveal', index: -1 }, { type: 'reveal', index: 1.5 }, { type: 'reveal' }, { type: 'x' }, null]) {
      expect(isBad(() => engine.parseAction!(bad))).toBe(true);
    }
    expect(engine.maxPayoutMult({ mines: 3 })).toBe(10);
  });

  it('places the mines with one shuffle at the start and hides them while active', () => {
    const rng = createRng('mines-s', 'c', 1);
    const s = engine.start(rng, { mines: 5 });
    expect(rng.cursor).toBe(24);
    expect(s.done).toBe(false);
    expect(new Set(s.state.spots).size).toBe(5);
    expect(s.view).toEqual({ mines: 5, revealed: [], multiplier: 1, next: 1.24 });
    expect(Object.keys(s.view).sort()).toEqual(['mines', 'multiplier', 'next', 'revealed']);
    const safe = [...Array(25).keys()].find((i) => !s.state.spots.includes(i))!;
    const a = engine.act!(rng, s.state, { type: 'reveal', index: safe });
    expect(a.done).toBe(false);
    expect(Object.keys(a.view).sort()).toEqual(['mines', 'multiplier', 'next', 'revealed']);
    expect(a.view.revealed).toEqual([safe]);
    expect(s.state.revealed).toEqual([]); // input state not mutated
  });

  it('collect, mine hit, repeated tile and early collect', () => {
    const st = board([0, 1, 2]);
    expect(isBad(() => engine.act!(createRng('a', 'b', 0), st, { type: 'cashout' }))).toBe(true);
    const one = engine.act!(createRng('a', 'b', 0), st, { type: 'reveal', index: 10 });
    expect(one.view.multiplier).toBe(1.13);
    expect(isBad(() => engine.act!(createRng('a', 'b', 0), one.state, { type: 'reveal', index: 10 }))).toBe(true);
    const out = engine.act!(createRng('a', 'b', 0), one.state, { type: 'cashout' });
    expect(out.done).toBe(true);
    expect(out.outcome!.payoutMult).toBe(1.13);
    expect(out.view.spots).toEqual([0, 1, 2]);
    expect(out.view.hit).toBeNull();
    const boom = engine.act!(createRng('a', 'b', 0), one.state, { type: 'reveal', index: 2 });
    expect(boom.done).toBe(true);
    expect(boom.outcome!.payoutMult).toBe(0);
    expect(boom.view.hit).toBe(2);
    expect(boom.view.multiplier).toBe(0);
  });

  it('opening every safe tile collects automatically at the cap', () => {
    let st = board([0, 1, 2]);
    let step = null;
    for (let i = 3; i < 25; i++) {
      step = engine.act!(createRng('a', 'b', 0), st, { type: 'reveal', index: i });
      st = step.state;
    }
    expect(step!.done).toBe(true);
    expect(step!.outcome!.payoutMult).toBe(10);
  });

  it('replays deterministically', () => {
    const seeds = { serverSeed: 'mines', clientSeed: 'c', nonce: 4 };
    const acts = [{ type: 'reveal', index: 7 }, { type: 'reveal', index: 12 }, { type: 'cashout' }];
    expect(replay(engine, seeds, { mines: 3 }, acts)).toEqual(replay(engine, seeds, { mines: 3 }, acts));
  });

  it('simulated mine placement is uniform and RTP matches the exact value', () => {
    const rng = createRng('sim-mines', 'g1', 0);
    const N = 60_000;
    const hits = new Array(25).fill(0);
    let paid = 0;
    for (let i = 0; i < N; i++) {
      const s = engine.start(rng, { mines: 5 });
      for (const p of s.state.spots) hits[p]++;
      let st = s.state;
      let step = s;
      for (let k = 0; k < 3 && !step.done; k++) {
        step = engine.act!(rng, st, { type: 'reveal', index: k * 6 });
        st = step.state;
      }
      if (!step.done) step = engine.act!(rng, st, { type: 'cashout' });
      paid += step.outcome!.payoutMult;
    }
    for (const h of hits) expect(Math.abs(h / N - 0.2)).toBeLessThan(0.01);
    const exact = minesSurvival(5, 3) * minesMultiplier(5, 3);
    expect(Math.abs(paid / N - exact)).toBeLessThan(0.02);
    for (const c of rtpCases) expect(c.expected!).toBeLessThan(1);
  });
});
