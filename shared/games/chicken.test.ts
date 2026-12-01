import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { CHICKEN_DIFFICULTIES, CHICKEN_LANES, chickenMultipliers, chickenStep, chickenSurvival, engine, rtpCases } from './chicken';

const isBad = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof EngineError && e.code === 'BAD_INPUT';
  }
  return false;
};
function fixed(values: number[]): Rng {
  let i = 0;
  return { next: () => values[i++], int: (n) => Math.floor(values[i++] * n), get cursor() { return i; } };
}

describe('chicken math', () => {
  it('lane steps and the paid table match legacy (rounded after every lane)', () => {
    expect(CHICKEN_DIFFICULTIES.map((d) => chickenStep(d.id))).toEqual([1.03, 1.16, 1.41, 1.98]);
    expect(chickenMultipliers('medium')).toEqual([1, 1.16, 1.35, 1.57, 1.82, 2.11, 2.45, 2.84, 3.29]);
    expect(chickenMultipliers('daredevil')[CHICKEN_LANES]).toBe(236.06);
    expect(chickenMultipliers('easy')).toEqual([1, 1.03, 1.06, 1.09, 1.12, 1.15, 1.18, 1.22, 1.26]);
    expect(chickenMultipliers('hard')[CHICKEN_LANES]).toBe(15.65);
  });

  it('exact EV of collecting after any lane is at most 0.99', () => {
    for (const d of CHICKEN_DIFFICULTIES) {
      const t = chickenMultipliers(d.id);
      for (let k = 1; k <= CHICKEN_LANES; k++) expect(chickenSurvival(d.id, k) * t[k]).toBeLessThanOrEqual(0.99 + 1e-12);
    }
  });
});

describe('chicken engine', () => {
  it('validates params and actions', () => {
    expect(engine.parseParams({ difficulty: 'hard' })).toEqual({ difficulty: 'hard' });
    for (const bad of [{}, { difficulty: 'insane' }, null]) expect(isBad(() => engine.parseParams(bad))).toBe(true);
    expect(engine.parseAction!({ type: 'cross' })).toEqual({ type: 'cross' });
    expect(engine.parseAction!({ type: 'cashout' })).toEqual({ type: 'cashout' });
    for (const bad of [{ type: 'jump' }, {}, null]) expect(isBad(() => engine.parseAction!(bad))).toBe(true);
    expect(engine.maxPayoutMult({ difficulty: 'medium' })).toBe(3.29);
  });

  it('decides all 8 lanes at the start and hides them while active', () => {
    const rng = createRng('chick', 'c', 1);
    const s = engine.start(rng, { difficulty: 'medium' });
    expect(rng.cursor).toBe(CHICKEN_LANES);
    expect(s.view).toEqual({ difficulty: 'medium', lane: 0, multiplier: 1, next: 1.16 });
    expect(JSON.stringify(s.view)).not.toContain('hit');
  });

  it('crosses, collects, gets hit, and auto-collects after lane 8', () => {
    // lanes: safe, safe, car, ...
    const st = engine.start(fixed([0.1, 0.84, 0.86, 0.1, 0.1, 0.1, 0.1, 0.1]), { difficulty: 'medium' }).state;
    expect(st.hits).toEqual([false, false, true, false, false, false, false, false]);
    expect(isBad(() => engine.act!(fixed([]), st, { type: 'cashout' }))).toBe(true);
    const a = engine.act!(fixed([]), st, { type: 'cross' });
    const b = engine.act!(fixed([]), a.state, { type: 'cross' });
    expect(b.view).toEqual({ difficulty: 'medium', lane: 2, multiplier: 1.35, next: 1.57 });
    expect(Object.keys(b.view).sort()).toEqual(['difficulty', 'lane', 'multiplier', 'next']);
    const out = engine.act!(fixed([]), b.state, { type: 'cashout' });
    expect(out.outcome!.payoutMult).toBe(1.35);
    expect(out.view.hits).toEqual(st.hits);
    expect(out.view.hitLane).toBeNull();
    const hit = engine.act!(fixed([]), b.state, { type: 'cross' });
    expect(hit.done).toBe(true);
    expect(hit.outcome!.payoutMult).toBe(0);
    expect(hit.view.hitLane).toBe(2);
    expect(a.state.lane).toBe(1); // inputs are not mutated
    let s = engine.start(fixed(new Array(8).fill(0.1)), { difficulty: 'daredevil' });
    while (!s.done) s = engine.act!(fixed([]), s.state, { type: 'cross' });
    expect(s.outcome!.payoutMult).toBe(236.06);
  });

  it('replays deterministically and simulates near the exact RTP', () => {
    const seeds = { serverSeed: 'chicken', clientSeed: 'c', nonce: 6 };
    const acts = [{ type: 'cross' }, { type: 'cross' }, { type: 'cashout' }];
    expect(replay(engine, seeds, { difficulty: 'easy' }, acts)).toEqual(replay(engine, seeds, { difficulty: 'easy' }, acts));
    const rng = createRng('sim-chicken', 'g1', 0);
    const N = 100_000;
    let paid = 0;
    for (let i = 0; i < N; i++) {
      let s = engine.start(rng, { difficulty: 'medium' });
      while (!s.done) s = engine.act!(rng, s.state, s.view.lane >= 3 ? { type: 'cashout' } : { type: 'cross' });
      paid += s.outcome!.payoutMult;
    }
    const exact = chickenSurvival('medium', 3) * chickenMultipliers('medium')[3];
    expect(Math.abs(paid / N - exact)).toBeLessThan(0.015);
    for (const c of rtpCases) expect(c.expected!).toBeLessThanOrEqual(0.99 + 1e-12);
  });
});
