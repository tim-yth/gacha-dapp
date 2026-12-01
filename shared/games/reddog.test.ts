import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { replay } from '../engine';
import { cardOf, engine, redDogPay, redDogSpread, rtpCases, settleRedDog } from './reddog';

function scripted(ints: number[]): Rng {
  let i = 0;
  return {
    next: () => 0,
    int: (n) => {
      const v = ints[i++] ?? 0;
      if (v >= n) throw new Error(`scripted ${v} >= ${n}`);
      return v;
    },
    get cursor() { return i; },
  };
}

function shoeRng(codes: number[]): Rng {
  const idx = Array.from({ length: 52 }, (_, i) => i);
  const ints: number[] = [];
  codes.forEach((c, pos) => {
    const j = idx.indexOf(c);
    ints.push(j - pos);
    [idx[pos], idx[j]] = [idx[j], idx[pos]];
  });
  return scripted(ints);
}

const code = (rank: number, suit = 0) => suit * 13 + rank - 1;

describe('red dog engine', () => {
  it('is deterministic and validates params', () => {
    const seeds = { serverSeed: 'rd', clientSeed: 'c', nonce: 9 };
    expect(replay(engine, seeds, {}).view).toEqual(replay(engine, seeds, {}).view);
    expect(engine.parseParams(undefined)).toEqual({});
    expect(() => engine.parseParams('x')).toThrow();
    expect(engine.maxPayoutMult({})).toBe(6.95);
  });

  it('pushes pairs and consecutive cards without a third card', () => {
    const pair = engine.start(shoeRng([code(8), code(8, 1)]), {});
    expect(pair.view.kind).toBe('pair');
    expect(pair.view.third).toBeNull();
    expect(pair.outcome!.payoutMult).toBe(1);
    const cons = engine.start(shoeRng([code(12), code(13, 3)]), {});
    expect(cons.view.kind).toBe('consecutive');
    expect(cons.outcome!.payoutMult).toBe(1);
    expect(cons.outcome!.summary).toBe('連號 Q–K · 退回');
    expect(redDogSpread({ rank: 1, suit: 0 }, { rank: 2, suit: 0 }).kind).toBe('consecutive');
  });

  it('pays by spread when the third card lands strictly between', () => {
    expect([1, 2, 3, 4, 7, 11].map(redDogPay)).toEqual([6.95, 5.79, 3.48, 2.32, 2.32, 2.32]);
    const win = engine.start(shoeRng([code(5), code(9), code(7)]), {}); // spread 3
    expect(win.view.spread).toBe(3);
    expect(win.outcome!.payoutMult).toBe(3.48);
    const edge = engine.start(shoeRng([code(5), code(9), code(9, 1)]), {}); // equal to an end: lose
    expect(edge.outcome!.payoutMult).toBe(0);
    const wide = engine.start(shoeRng([code(1), code(13), code(2)]), {}); // A low, K high
    expect(wide.view.spread).toBe(11);
    expect(wide.outcome!.payoutMult).toBe(2.32);
    expect(settleRedDog(cardOf(code(3)), cardOf(code(5)), cardOf(code(4))).payoutMult).toBe(6.95);
  });

  it('never reuses a card', () => {
    for (let n = 0; n < 300; n++) {
      const v = engine.start(createRng('rd-deck', 'c', n), {}).view;
      const all = [v.first, v.second, ...(v.third ? [v.third] : [])].map((c) => c.rank * 4 + c.suit);
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it('has EV below 1 (exact over all 52 × 51 × 50 deals)', () => {
    let ev = 0;
    for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) {
      if (b === a) continue;
      const first = cardOf(a);
      const second = cardOf(b);
      if (redDogSpread(first, second).kind !== 'spread') {
        ev += settleRedDog(first, second, null).payoutMult / (52 * 51);
        continue;
      }
      for (let c = 0; c < 52; c++) {
        if (c === a || c === b) continue;
        ev += settleRedDog(first, second, cardOf(c)).payoutMult / (52 * 51 * 50);
      }
    }
    console.log(`red dog exact EV ${ev.toFixed(5)}`);
    expect(ev).toBeLessThan(1);
    expect(ev).toBeCloseTo(0.99051, 4);
    expect(rtpCases[0].expected).toBeCloseTo(ev, 3);
  }, 30_000);
});
