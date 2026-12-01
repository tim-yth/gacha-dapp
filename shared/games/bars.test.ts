import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import type { BarsOutcome } from './bars';
import { arcAt, BARS_HOUSE_WEIGHT, BARS_OUT, BARS_RING, BARS_TOTAL, barsChance, engine, rtpCases, settle } from './bars';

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

describe('bars', () => {
  it('keeps the legacy outcomes and weights', () => {
    expect(BARS_OUT.map((b) => [b.mult, b.weight])).toEqual([[2.06, 4800], [4.13, 2400], [8.25, 1200], [16.5, 600], [33, 300], [66, 150]]);
    expect(BARS_OUT.reduce((s, b) => s + b.weight, 0) + BARS_HOUSE_WEIGHT).toBe(BARS_TOTAL);
  });

  it('draws every arc as wide as its chance', () => {
    let acc = 0;
    const units: Record<string, number> = {};
    for (const a of BARS_RING) {
      expect(a.start).toBe(acc);
      acc += a.units;
      units[a.outcome] = (units[a.outcome] ?? 0) + a.units;
    }
    expect(acc).toBe(BARS_TOTAL);
    for (const b of BARS_OUT) expect(units[b.key]).toBe(b.weight);
    expect(units.house).toBe(BARS_HOUSE_WEIGHT);
    expect(barsChance('house')).toBe(0.055);
    expect(barsChance('x64')).toBe(0.015);
  });

  it('returns 98.88%–99.12% per pick (exact)', () => {
    const evs = BARS_OUT.map((b) => {
      // exact: sweep the resting point over a grid that hits every unit equally
      const N = BARS_TOTAL * 4;
      let sum = 0;
      for (let k = 0; k < N; k++) sum += engine.start(floats([(k + 0.5) / N]), { pick: b.key }).outcome!.payoutMult;
      return sum / N;
    });
    expect(evs.map((x) => Number(x.toFixed(4)))).toEqual([0.9888, 0.9912, 0.99, 0.99, 0.99, 0.99]);
    for (const x of evs) expect(x).toBeLessThanOrEqual(1);
    rtpCases.forEach((c, i) => expect(c.expected).toBeCloseTo(evs[i], 10));
  });

  it('settles on the arc under the pointer', () => {
    BARS_RING.forEach((a, i) => {
      const u = a.start + a.units / 2;
      expect(arcAt(u)).toBe(i);
      const pick = a.outcome === 'house' ? 'x2' : a.outcome;
      const s = settle({ pick }, u);
      expect(s.view.landed).toBe(a.outcome as BarsOutcome);
      expect(s.view.win).toBe(a.outcome !== 'house');
      expect(s.outcome!.payoutMult).toBe(a.outcome === 'house' ? 0 : BARS_OUT.find((b) => b.key === pick)!.mult);
    });
    expect(settle({ pick: 'x4' }, 0).outcome!.payoutMult).toBe(0); // first arc is 2.06x
  });

  it('validates the pick', () => {
    for (const raw of [undefined, {}, { pick: 'x3' }, { pick: 2.06 }, 'x2']) {
      expect(() => engine.parseParams(raw)).toThrow(EngineError);
    }
    expect(engine.parseParams({ pick: 'x16', other: true })).toEqual({ pick: 'x16' });
    expect(engine.maxPayoutMult({ pick: 'x64' })).toBe(66);
  });

  it('is deterministic and uses one float', () => {
    const seeds = { serverSeed: 'b', clientSeed: 'a', nonce: 2 };
    expect(replay(engine, seeds, { pick: 'x8' })).toEqual(replay(engine, seeds, { pick: 'x8' }));
    const rng = createRng('b', 'a', 3);
    engine.start(rng, { pick: 'x2' });
    expect(rng.cursor).toBe(1);
  });
});
