import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { FLIP_MULT, engine, rtpCases } from './flip';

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

describe('flip', () => {
  it('validates params', () => {
    expect(engine.parseParams({ side: 'heads' })).toEqual({ side: 'heads' });
    expect(engine.parseParams({ side: 'tails' })).toEqual({ side: 'tails' });
    for (const bad of [{}, null, { side: 'edge' }, { side: 1 }]) expect(isBad(() => engine.parseParams(bad))).toBe(true);
    expect(engine.maxPayoutMult({ side: 'heads' })).toBe(1.98);
  });

  it('the coin depends only on the float; a correct call pays 1.98x', () => {
    const r = (u: number, side: 'heads' | 'tails') => engine.start(fixed([u]), { side });
    expect(r(0.2, 'heads').view).toEqual({ side: 'heads', result: 'heads', win: true });
    expect(r(0.2, 'heads').outcome!.payoutMult).toBe(FLIP_MULT);
    expect(r(0.2, 'tails').view.result).toBe('heads');
    expect(r(0.2, 'tails').outcome!.payoutMult).toBe(0);
    expect(r(0.5, 'tails').outcome!.payoutMult).toBe(1.98);
    expect(r(0.49999, 'tails').view.result).toBe('heads');
  });

  it('exact RTP 0.99', () => {
    expect(0.5 * FLIP_MULT).toBeCloseTo(0.99, 10);
    for (const c of rtpCases) expect(c.expected).toBe(0.99);
  });

  it('replays deterministically and simulates near 0.99', () => {
    const seeds = { serverSeed: 'flip', clientSeed: 'c', nonce: 1 };
    expect(replay(engine, seeds, { side: 'tails' })).toEqual(replay(engine, seeds, { side: 'tails' }));
    const rng = createRng('sim-flip', 'g1', 0);
    let paid = 0;
    const N = 200_000;
    for (let i = 0; i < N; i++) paid += engine.start(rng, { side: 'heads' }).outcome!.payoutMult;
    expect(Math.abs(paid / N - 0.99)).toBeLessThan(0.01);
  });
});
