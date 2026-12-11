import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { LIMBO_RESULT_MAX, LIMBO_TARGET_MAX, LIMBO_TARGET_MIN, engine, resultFromFloat, rtpCases, targetWinChance } from './limbo';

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

describe('limbo', () => {
  it('validates params', () => {
    expect(engine.parseParams({ target: 2 })).toEqual({ target: 2 });
    expect(engine.parseParams({ target: 1.01 })).toEqual({ target: 1.01 });
    expect(engine.parseParams({ target: 20 })).toEqual({ target: 20 });
    expect(engine.parseParams({ target: 1_000_000 })).toEqual({ target: 1_000_000 });
    expect(engine.parseParams({ target: 12_345.678 })).toEqual({ target: 12_345.68 });
    for (const bad of [{}, null, { target: 1 }, { target: 1_000_000.01 }, { target: Infinity }, { target: '2' }, { target: Number.NaN }]) {
      expect(isBad(() => engine.parseParams(bad))).toBe(true);
    }
    expect(engine.maxPayoutMult({ target: 7 })).toBe(7);
  });

  it('result is floored 0.99 / u within 1.00–1,000,000.00', () => {
    expect(resultFromFloat(0.5, LIMBO_RESULT_MAX)).toBe(1.98);
    expect(resultFromFloat(0.33, LIMBO_RESULT_MAX)).toBe(3);
    expect(resultFromFloat(0.995, LIMBO_RESULT_MAX)).toBe(1);
    expect(resultFromFloat(0.001, LIMBO_RESULT_MAX)).toBe(990);
    expect(resultFromFloat(1e-7, LIMBO_RESULT_MAX)).toBe(1_000_000);
    expect(resultFromFloat(0, LIMBO_RESULT_MAX)).toBe(1_000_000);
    // Rounds before 2026-12-12 showed results above 100x as 100.00x (slide and pump still cap their own way).
    expect(resultFromFloat(0.001, 100)).toBe(100);
  });

  it('P(result ≥ t) = 0.99 / t: the boundary float for every target sits at 0.99 / t', () => {
    // Every cent up to 100x, then about 1,000 targets per decade up to the cap.
    for (let c = LIMBO_TARGET_MIN * 100; c <= LIMBO_TARGET_MAX * 100; c += c < 10_000 ? 1 : Math.floor(c / 433)) {
      const t = c / 100;
      const edge = 0.99 / t;
      expect(resultFromFloat(edge * (1 - 1e-12), LIMBO_RESULT_MAX)).toBeGreaterThanOrEqual(t);
      expect(resultFromFloat(edge * (1 + 1e-9), LIMBO_RESULT_MAX)).toBeLessThan(t);
    }
  });

  it('exact EV for every target is 0.99 (+ the 32-bit float grain: 99.02% at most, near 1,000,000x)', () => {
    let max = 0;
    for (let c = LIMBO_TARGET_MIN * 100; c <= LIMBO_TARGET_MAX * 100; c++) {
      const t = c / 100;
      const p = (Math.floor(targetWinChance(t) * TWO32) + 1) / TWO32; // floats k/2^32 ≤ 0.99/t
      max = Math.max(max, p * t);
    }
    expect(max).toBeLessThan(0.9903);
  });

  it('pays the target when the result reaches it', () => {
    const r = (u: number, target: number) => engine.start(fixed([u]), { target });
    expect(r(0.33, 3).view).toEqual({ target: 3, result: 3, win: true });
    expect(r(0.33, 3).outcome!.payoutMult).toBe(3);
    expect(r(0.33, 3.01).outcome!.payoutMult).toBe(0);
    expect(r(0.33, 3.01).view.win).toBe(false);
  });

  it('replays deterministically and simulates near 0.99', () => {
    const seeds = { serverSeed: 'limbo', clientSeed: 'c', nonce: 5 };
    expect(replay(engine, seeds, { target: 2 })).toEqual(replay(engine, seeds, { target: 2 }));
    const rng = createRng('sim-limbo', 'g1', 0);
    const N = 200_000;
    let paid = 0;
    for (let i = 0; i < N; i++) paid += engine.start(rng, { target: 2 }).outcome!.payoutMult;
    expect(Math.abs(paid / N - 0.99)).toBeLessThan(0.01);
    for (const c of rtpCases) expect(c.expected).toBe(0.99);
  });
});
