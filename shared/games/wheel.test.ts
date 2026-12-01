import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { engine, rtpCases, segmentAt, settle, WHEEL_GEOMETRY, WHEEL_ODDS, WHEEL_SEGS, WHEEL_UNITS, WHEEL_UNITS_BY_MULT } from './wheel';

function floats(xs: number[]): Rng {
  let i = 0;
  return {
    next: () => xs[i++],
    int: (n: number) => Math.floor(xs[i++] * n),
    get cursor() {
      return i;
    },
  };
}

describe('wheel', () => {
  it('keeps the legacy 54 segments', () => {
    expect(WHEEL_SEGS).toHaveLength(54);
    const count = (m: number) => WHEEL_SEGS.filter((x) => x === m).length;
    expect([count(0), count(1.5), count(2), count(5), count(50)]).toEqual([27, 21, 4, 1, 1]);
    expect(WHEEL_SEGS[53]).toBe(50);
  });

  it('reproduces the legacy distribution exactly (class, then a segment of that class)', () => {
    const legacyClass: Record<string, number> = { '0': 0.585, '1.5': 0.315, '2': 0.07, '5': 0.025, '50': 0.005 };
    const total = WHEEL_SEGS.reduce((s, m) => s + WHEEL_UNITS_BY_MULT[String(m)], 0);
    expect(total).toBe(WHEEL_UNITS);
    for (const o of WHEEL_ODDS) expect(o.chance).toBeCloseTo(legacyClass[String(o.mult)], 12);
    // every segment's chance = class chance ÷ segments in the class (the legacy two-step pick)
    WHEEL_GEOMETRY.forEach((g, i) => {
      const n = WHEEL_SEGS.filter((m) => m === WHEEL_SEGS[i]).length;
      expect(g.size).toBeCloseTo(legacyClass[String(WHEEL_SEGS[i])] / n, 12);
    });
    const ev = WHEEL_GEOMETRY.reduce((s, g) => s + g.size * g.mult, 0);
    expect(ev).toBeCloseTo(0.9875, 12);
    expect(rtpCases[0].expected).toBe(0.9875);
  });

  it('maps the resting point to the segment under the pointer', () => {
    expect(segmentAt(0)).toBe(0);
    expect(segmentAt(25.999)).toBe(0);
    expect(segmentAt(26)).toBe(1);
    expect(segmentAt(WHEEL_UNITS - 0.0001)).toBe(53);
    for (let i = 0; i < 54; i++) {
      const g = WHEEL_GEOMETRY[i];
      const mid = (g.start + g.size / 2) * WHEEL_UNITS;
      const step = settle(mid);
      expect(step.view.segment).toBe(i);
      expect(step.outcome!.payoutMult).toBe(WHEEL_SEGS[i]);
      expect(step.view.at).toBeGreaterThanOrEqual(g.start);
      expect(step.view.at).toBeLessThan(g.start + g.size);
    }
    // exact EV by sweeping the float on a fine grid
    const N = 120000;
    let sum = 0;
    for (let k = 0; k < N; k++) sum += engine.start(floats([(k + 0.5) / N]), {}).outcome!.payoutMult;
    expect(sum / N).toBeCloseTo(0.9875, 6);
  });

  it('is deterministic and uses one float', () => {
    const seeds = { serverSeed: 'x', clientSeed: 'y', nonce: 4 };
    expect(replay(engine, seeds, {})).toEqual(replay(engine, seeds, {}));
    const rng = createRng('x', 'y', 5);
    engine.start(rng, engine.parseParams({}));
    expect(rng.cursor).toBe(1);
    expect(engine.maxPayoutMult({})).toBe(50);
  });

  it('simulates near 98.75%', () => {
    const N = 40000;
    let sum = 0;
    for (let nonce = 0; nonce < N; nonce++) sum += engine.start(createRng('sim', 'wheel', nonce), {}).outcome!.payoutMult;
    // sd per spin ≈ 3.6 → sd of the mean ≈ 0.018
    expect(Math.abs(sum / N - 0.9875)).toBeLessThan(0.09);
  });
});
