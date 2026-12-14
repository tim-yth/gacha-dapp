import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { TOWER_FLOORS, engine, rtpCases, towerColumns, towerMultiplier, towerRtp, towerSurvival } from './tower';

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

describe('tower math', () => {
  it('floor multipliers match legacy 0.99 × (4/3)^k', () => {
    expect(Array.from({ length: TOWER_FLOORS }, (_, i) => towerMultiplier(i + 1))).toEqual([1.32, 1.76, 2.35, 3.13, 4.17, 5.56, 7.42, 9.89, 13.19]);
    expect(towerMultiplier(0)).toBe(1);
  });

  it('exact EV of collecting after any floor is 98.96%–99.14%', () => {
    for (let k = 1; k <= TOWER_FLOORS; k++) {
      const ev = towerSurvival(k) * towerMultiplier(k);
      expect(ev).toBeGreaterThan(0.989);
      expect(ev).toBeLessThan(0.9915);
    }
  });

  it('hard floor multipliers are 0.99 × 2^k, never rounded up', () => {
    expect(towerColumns('hard')).toBe(2);
    expect(towerColumns()).toBe(4);
    expect(Array.from({ length: TOWER_FLOORS }, (_, i) => towerMultiplier(i + 1, 'hard'))).toEqual([1.98, 3.96, 7.92, 15.84, 31.68, 63.36, 126.72, 253.44, 506.88]);
    expect(towerMultiplier(0, 'hard')).toBe(1);
    for (let k = 1; k <= TOWER_FLOORS; k++) expect(Math.round(towerMultiplier(k, 'hard') * 100)).toBeLessThanOrEqual(Math.floor(99 * 2 ** k));
  });

  it('exact RTP of every stopping floor is below 100% in both modes; best = easy 3 floors 99.140625%, hard 99%', () => {
    const easy = Array.from({ length: TOWER_FLOORS }, (_, i) => towerRtp(i + 1));
    const hard = Array.from({ length: TOWER_FLOORS }, (_, i) => towerRtp(i + 1, 'hard'));
    for (const r of [...easy, ...hard]) expect(r).toBeLessThan(1);
    // Exact in cents: easy 3^k × cents / 4^k, hard cents / 2^k.
    for (let k = 1; k <= TOWER_FLOORS; k++) {
      expect(3 ** k * Math.round(towerMultiplier(k) * 100)).toBeLessThan(100 * 4 ** k);
      expect(Math.round(towerMultiplier(k, 'hard') * 100)).toBe(99 * 2 ** k);
    }
    expect(Math.max(...easy)).toBeCloseTo(0.99140625, 12);
    expect(easy.indexOf(Math.max(...easy))).toBe(2);
    for (const r of hard) expect(r).toBeCloseTo(0.99, 12);
  });
});

describe('tower engine', () => {
  it('validates params and actions', () => {
    expect(engine.parseParams(undefined)).toEqual({});
    expect(engine.parseParams({})).toEqual({});
    expect(engine.parseParams(null)).toEqual({});
    expect(engine.parseParams({ mode: 'easy' })).toEqual({});
    expect(engine.parseParams({ mode: 'hard' })).toEqual({ mode: 'hard' });
    for (const p of ['x', 1, [], { mode: 'HARD' }, { mode: 2 }, { mode: null }, { mode: 'hard', x: 1 }, { level: 'hard' }]) {
      expect(isBad(() => engine.parseParams(p))).toBe(true);
    }
    expect(engine.parseAction!({ type: 'pick', column: 3 })).toEqual({ type: 'pick', column: 3 });
    for (const bad of [{ type: 'pick', column: 4 }, { type: 'pick', column: -1 }, { type: 'pick' }, { type: 'up' }, null]) {
      expect(isBad(() => engine.parseAction!(bad))).toBe(true);
    }
    expect(engine.maxPayoutMult({})).toBe(13.19);
    expect(engine.maxPayoutMult({ mode: 'hard' })).toBe(506.88);
  });

  it('places one trap per floor at the start and hides them while active', () => {
    const rng = createRng('tower', 'c', 1);
    const s = engine.start(rng, {});
    expect(rng.cursor).toBe(TOWER_FLOORS);
    expect(s.state.traps.every((c) => c >= 0 && c < 4)).toBe(true);
    expect(s.view).toEqual({ floor: 0, picks: [], multiplier: 1, next: 1.32 });
  });

  it('climbs, collects, hits a trap and auto-collects at the top', () => {
    const st = engine.start(fixed([0, 0.3, 0.6, 0.9, 0, 0, 0, 0, 0]), {}).state; // traps 0,1,2,3,0,...
    expect(st.traps).toEqual([0, 1, 2, 3, 0, 0, 0, 0, 0]);
    expect(isBad(() => engine.act!(fixed([]), st, { type: 'cashout' }))).toBe(true);
    const a = engine.act!(fixed([]), st, { type: 'pick', column: 2 });
    expect(a.view).toEqual({ floor: 1, picks: [2], multiplier: 1.32, next: 1.76 });
    expect(Object.keys(a.view).sort()).toEqual(['floor', 'multiplier', 'next', 'picks']);
    const out = engine.act!(fixed([]), a.state, { type: 'cashout' });
    expect(out.outcome!.payoutMult).toBe(1.32);
    expect(out.view.traps).toEqual(st.traps);
    const trap = engine.act!(fixed([]), a.state, { type: 'pick', column: 1 });
    expect(trap.outcome!.payoutMult).toBe(0);
    expect(trap.view.hitFloor).toBe(1);
    expect(a.state.picks).toEqual([2]);
    let s = engine.start(fixed(new Array(9).fill(0)), {});
    while (!s.done) s = engine.act!(fixed([]), s.state, { type: 'pick', column: 3 });
    expect(s.outcome!.payoutMult).toBe(13.19);
    expect(s.view.floor).toBe(9);
  });

  it('old rounds ({} / no params) replay exactly as before', () => {
    const seeds = { serverSeed: 'legacy', clientSeed: 'c', nonce: 3 };
    const acts = [{ type: 'pick', column: 0 }, { type: 'pick', column: 1 }, { type: 'pick', column: 2 }, { type: 'cashout' }];
    const a = replay(engine, seeds, {}, acts);
    const b = replay(engine, seeds, undefined, acts);
    expect(b).toEqual(a);
    expect(a.state.mode).toBeUndefined();
    expect('mode' in a.view).toBe(false);
    expect(a.state.traps.length).toBe(TOWER_FLOORS);
  });

  it('hard mode: 2 tiles per floor, one trap, higher multipliers', () => {
    const rng = createRng('tower', 'h', 1);
    const s0 = engine.start(rng, { mode: 'hard' });
    expect(rng.cursor).toBe(TOWER_FLOORS);
    expect(s0.state.traps.every((c) => c === 0 || c === 1)).toBe(true);
    expect(s0.view).toEqual({ floor: 0, picks: [], multiplier: 1, next: 1.98, mode: 'hard' });
    const st = engine.start(fixed([0, 0.6, 0, 0, 0, 0, 0, 0, 0]), { mode: 'hard' }).state; // traps 0,1,0,...
    expect(st.traps).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(isBad(() => engine.act!(fixed([]), st, { type: 'pick', column: 2 }))).toBe(true);
    expect(isBad(() => engine.act!(fixed([]), st, { type: 'pick', column: 3 }))).toBe(true);
    const a = engine.act!(fixed([]), st, { type: 'pick', column: 1 });
    expect(a.view).toEqual({ floor: 1, picks: [1], multiplier: 1.98, next: 3.96, mode: 'hard' });
    const out = engine.act!(fixed([]), a.state, { type: 'cashout' });
    expect(out.outcome!.payoutMult).toBe(1.98);
    expect(out.outcome!.summary).toContain('困難');
    const trap = engine.act!(fixed([]), a.state, { type: 'pick', column: 1 });
    expect(trap.outcome!.payoutMult).toBe(0);
    expect(trap.view.hitFloor).toBe(1);
    let s = engine.start(fixed(new Array(9).fill(0)), { mode: 'hard' });
    while (!s.done) s = engine.act!(fixed([]), s.state, { type: 'pick', column: 1 });
    expect(s.outcome!.payoutMult).toBe(506.88);
    const rng2 = createRng('sim-tower-hard', 'g1', 0);
    const N = 200_000;
    let paid = 0;
    for (let i = 0; i < N; i++) {
      let r = engine.start(rng2, { mode: 'hard' });
      while (!r.done) r = engine.act!(rng2, r.state, r.view.floor >= 1 ? { type: 'cashout' } : { type: 'pick', column: i % 2 });
      paid += r.outcome!.payoutMult;
    }
    expect(Math.abs(paid / N - 0.99)).toBeLessThan(0.01);
  });

  it('replays deterministically and simulates near the exact RTP', () => {
    const seeds = { serverSeed: 'tower', clientSeed: 'c', nonce: 7 };
    const acts = [{ type: 'pick', column: 1 }, { type: 'pick', column: 2 }, { type: 'cashout' }];
    expect(replay(engine, seeds, {}, acts)).toEqual(replay(engine, seeds, {}, acts));
    const rng = createRng('sim-tower', 'g1', 0);
    const N = 150_000;
    let paid = 0;
    for (let i = 0; i < N; i++) {
      let s = engine.start(rng, {});
      while (!s.done) s = engine.act!(rng, s.state, s.view.floor >= 1 ? { type: 'cashout' } : { type: 'pick', column: i % 4 });
      paid += s.outcome!.payoutMult;
    }
    expect(Math.abs(paid / N - 0.99)).toBeLessThan(0.01);
    for (const c of rtpCases) expect(c.expected!).toBeLessThan(0.9915);
    expect(rtpCases.some((c) => (c.params as { mode?: string }).mode === 'hard')).toBe(true);
  });
});
