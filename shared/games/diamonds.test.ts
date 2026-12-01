import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { DIAMOND_ODDS, DIAMOND_PAY, engine, evaluateGems, rtpCases } from './diamonds';

function gemRng(gems: number[]): Rng {
  let i = 0;
  return {
    next: () => gems[i++] / 6,
    int: (n: number) => {
      if (n !== 6) throw new Error('gems only');
      return gems[i++];
    },
    get cursor() {
      return i;
    },
  };
}

describe('diamonds', () => {
  it('keeps the legacy paytable', () => {
    expect(DIAMOND_PAY).toEqual({ 3: 1.48, 4: 2.9, 5: 5, 6: 20, 7: 100 });
    expect(engine.maxPayoutMult({})).toBe(100);
  });

  it('pays by the largest group', () => {
    expect(evaluateGems([0, 0, 0, 1, 2, 3, 4])).toEqual({ best: 3, topKinds: [0], matched: [0, 1, 2], mult: 1.48 });
    expect(evaluateGems([0, 1, 0, 1, 0, 1, 2])).toEqual({ best: 3, topKinds: [0, 1], matched: [0, 1, 2, 3, 4, 5], mult: 1.48 });
    expect(evaluateGems([0, 1, 2, 3, 4, 5, 0])).toEqual({ best: 2, topKinds: [], matched: [], mult: 0 });
    expect(evaluateGems([5, 5, 5, 5, 5, 5, 5]).mult).toBe(100);
    expect(evaluateGems([2, 2, 2, 2, 1, 2, 2]).mult).toBe(20);
  });

  it('returns 98.93% (enumerating all 6^7 deals through the engine)', () => {
    const total = 6 ** 7;
    let sum = 0;
    const freq: Record<number, number> = {};
    const gems = new Array<number>(7);
    for (let code = 0; code < total; code++) {
      let x = code;
      for (let i = 0; i < 7; i++) {
        gems[i] = x % 6;
        x = Math.floor(x / 6);
      }
      const s = engine.start(gemRng(gems), {});
      sum += s.outcome!.payoutMult;
      freq[s.view.best] = (freq[s.view.best] ?? 0) + 1;
    }
    const ev = sum / total;
    expect(ev).toBeLessThanOrEqual(0.99);
    expect(ev).toBeCloseTo(0.989294, 6);
    expect(rtpCases[0].expected).toBeCloseTo(ev, 4);
    for (let k = 1; k <= 7; k++) expect(DIAMOND_ODDS[k]).toBeCloseTo((freq[k] ?? 0) / total, 12);
  });

  it('is deterministic and uses 7 floats', () => {
    const seeds = { serverSeed: 'd', clientSeed: 'g', nonce: 0 };
    expect(replay(engine, seeds, {})).toEqual(replay(engine, seeds, {}));
    const rng = createRng('d', 'g', 1);
    const s = engine.start(rng, {});
    expect(rng.cursor).toBe(7);
    expect(s.view.gems).toHaveLength(7);
  });
});
