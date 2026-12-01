import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { SLIDE_TARGET_MAX, SLIDE_TARGET_MIN, engine, rtpCases, slideRailPosition } from './slide';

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
const TWO32 = 2 ** 32;

describe('slide', () => {
  it('validates params (1.10–10.00, as legacy)', () => {
    expect(engine.parseParams({ target: 1.1 })).toEqual({ target: 1.1 });
    expect(engine.parseParams({ target: 10 })).toEqual({ target: 10 });
    for (const bad of [{}, { target: 1.09 }, { target: 10.01 }, { target: 'x' }]) expect(isBad(() => engine.parseParams(bad))).toBe(true);
  });

  it('result stays on the 1x–10x rail and wins at or beyond the target', () => {
    const r = (u: number, target: number) => engine.start(fixed([u]), { target });
    expect(r(0.0001, 2).view.result).toBe(10);
    expect(r(0.0001, 10).outcome!.payoutMult).toBe(10);
    expect(r(0.999, 1.1).view.result).toBe(1);
    expect(r(0.495, 2).outcome!.payoutMult).toBe(2);
    expect(r(0.496, 2).outcome!.payoutMult).toBe(0);
    expect(slideRailPosition(1)).toBe(0);
    expect(slideRailPosition(10)).toBe(1);
    expect(slideRailPosition(Math.sqrt(10))).toBeCloseTo(0.5, 10);
  });

  it('exact EV for every target is 0.99 (+ float grain)', () => {
    let max = 0;
    for (let c = Math.round(SLIDE_TARGET_MIN * 100); c <= SLIDE_TARGET_MAX * 100; c++) {
      const t = c / 100;
      const edge = 0.99 / t;
      expect(engine.start(fixed([edge * (1 - 1e-12)]), { target: t }).view.win).toBe(true);
      expect(engine.start(fixed([edge * (1 + 1e-9)]), { target: t }).view.win).toBe(false);
      max = Math.max(max, ((Math.floor(edge * TWO32) + 1) / TWO32) * t);
    }
    expect(max).toBeLessThanOrEqual(0.99 + 1e-8);
  });

  it('replays deterministically and simulates near 0.99', () => {
    const seeds = { serverSeed: 'slide', clientSeed: 'c', nonce: 2 };
    expect(replay(engine, seeds, { target: 3 })).toEqual(replay(engine, seeds, { target: 3 }));
    const rng = createRng('sim-slide', 'g1', 0);
    const N = 200_000;
    let paid = 0;
    for (let i = 0; i < N; i++) paid += engine.start(rng, { target: 2 }).outcome!.payoutMult;
    expect(Math.abs(paid / N - 0.99)).toBeLessThan(0.01);
    for (const c of rtpCases) expect(c.expected).toBe(0.99);
  });
});
