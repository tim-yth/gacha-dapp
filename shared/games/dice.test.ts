import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { DICE_CHANCE_MAX, DICE_CHANCE_MIN, diceMultiplier, diceRtp, engine, rtpCases } from './dice';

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

describe('dice', () => {
  it('payout table matches the legacy formula for every chance', () => {
    for (let c = DICE_CHANCE_MIN; c <= DICE_CHANCE_MAX; c++) {
      expect(diceMultiplier(c)).toBe(Math.round((0.99 / (c / 100)) * 100) / 100);
    }
    expect(diceMultiplier(50)).toBe(1.98);
    expect(diceMultiplier(10)).toBe(9.9);
    expect(diceMultiplier(90)).toBe(1.1);
    expect(diceMultiplier(40)).toBe(2.47); // legacy float rounding, kept
  });

  it('exact RTP is 98.60%–99.44% and never above 1', () => {
    let min = 1;
    let max = 0;
    for (let c = DICE_CHANCE_MIN; c <= DICE_CHANCE_MAX; c++) {
      min = Math.min(min, diceRtp(c));
      max = Math.max(max, diceRtp(c));
    }
    expect(min).toBeCloseTo(0.986, 4);
    expect(max).toBeCloseTo(0.9944, 4);
    expect(max).toBeLessThan(1);
  });

  it('validates params', () => {
    expect(engine.parseParams({ chance: 50 })).toEqual({ chance: 50 });
    for (const bad of [{}, null, { chance: 9 }, { chance: 91 }, { chance: 50.5 }, { chance: '50' }]) {
      expect(isBad(() => engine.parseParams(bad))).toBe(true);
    }
    expect(engine.maxPayoutMult({ chance: 25 })).toBe(3.96);
  });

  it('wins exactly when the roll is below the chance', () => {
    const at = (u: number) => engine.start(fixed([u]), { chance: 50 });
    expect(at(0.495).view).toEqual({ chance: 50, roll: 49, win: true, multiplier: 1.98 });
    expect(at(0.495).outcome!.payoutMult).toBe(1.98);
    expect(at(0.5).view.roll).toBe(50);
    expect(at(0.5).view.win).toBe(false);
    expect(at(0.5).outcome!.payoutMult).toBe(0);
    expect(at(0).view.roll).toBe(0);
    expect(at(0.9999999).view.roll).toBe(99);
    expect(at(0.5).done).toBe(true);
  });

  it('replays deterministically', () => {
    const seeds = { serverSeed: 'dice-s', clientSeed: 'c', nonce: 9 };
    expect(replay(engine, seeds, { chance: 33 })).toEqual(replay(engine, seeds, { chance: 33 }));
  });

  it('simulated RTP matches the exact value', () => {
    const rng = createRng('sim-dice', 'g1', 0);
    const N = 200_000;
    let paid = 0;
    let wins = 0;
    for (let i = 0; i < N; i++) {
      const s = engine.start(rng, { chance: 50 });
      paid += s.outcome!.payoutMult;
      if (s.view.win) wins++;
    }
    expect(Math.abs(paid / N - diceRtp(50))).toBeLessThan(0.01);
    expect(Math.abs(wins / N - 0.5)).toBeLessThan(0.005);
    for (const c of rtpCases) expect(c.expected!).toBeLessThan(1);
  });
});
