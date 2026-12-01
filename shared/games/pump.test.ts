import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { PUMP_BURST_MAX, PUMP_TARGET_MAX, PUMP_TARGET_MIN, engine, rtpCases } from './pump';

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

describe('pump', () => {
  it('validates params (1.10–10.00, as legacy)', () => {
    expect(engine.parseParams({ target: 2.5 })).toEqual({ target: 2.5 });
    for (const bad of [{}, { target: 1 }, { target: 10.5 }, { target: null }]) expect(isBad(() => engine.parseParams(bad))).toBe(true);
    expect(engine.maxPayoutMult({ target: 4 })).toBe(4);
  });

  it('burst point is floored 0.99 / u within 1.00–20.00 and reaching the target wins', () => {
    const r = (u: number, target: number) => engine.start(fixed([u]), { target });
    expect(r(0.0001, 2).view.burst).toBe(PUMP_BURST_MAX);
    expect(r(0.999, 1.1).view.burst).toBe(1);
    expect(r(0.33, 3).view).toEqual({ target: 3, burst: 3, win: true });
    expect(r(0.33, 3.01).outcome!.payoutMult).toBe(0);
    expect(r(0.33, 2).outcome!.payoutMult).toBe(2);
  });

  it('exact EV for every target is 0.99 (+ float grain)', () => {
    let max = 0;
    for (let c = Math.round(PUMP_TARGET_MIN * 100); c <= PUMP_TARGET_MAX * 100; c++) {
      const t = c / 100;
      const edge = 0.99 / t;
      expect(engine.start(fixed([edge * (1 - 1e-12)]), { target: t }).view.win).toBe(true);
      expect(engine.start(fixed([edge * (1 + 1e-9)]), { target: t }).view.win).toBe(false);
      max = Math.max(max, ((Math.floor(edge * TWO32) + 1) / TWO32) * t);
    }
    expect(max).toBeLessThanOrEqual(0.99 + 1e-8);
  });

  it('replays deterministically and simulates near 0.99', () => {
    const seeds = { serverSeed: 'pump', clientSeed: 'c', nonce: 8 };
    expect(replay(engine, seeds, { target: 1.5 })).toEqual(replay(engine, seeds, { target: 1.5 }));
    const rng = createRng('sim-pump', 'g1', 0);
    const N = 200_000;
    let paid = 0;
    for (let i = 0; i < N; i++) paid += engine.start(rng, { target: 2 }).outcome!.payoutMult;
    expect(Math.abs(paid / N - 0.99)).toBeLessThan(0.01);
    for (const c of rtpCases) expect(c.expected).toBe(0.99);
  });
});
