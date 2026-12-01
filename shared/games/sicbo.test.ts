import { describe, expect, it } from 'vitest';
import { EngineError, r2, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import type { SicboBet } from './sicbo';
import { engine, rtpCases, SICBO_COUNTS, SICBO_TOTAL_PAY, SICBO_TOTALS, sicboPay, sicboWays } from './sicbo';

function dieRng(dice: number[]): Rng {
  let i = 0;
  return {
    next: () => (dice[i++] - 1) / 6,
    int: (n: number) => {
      if (n !== 6) throw new Error('dice only');
      return dice[i++] - 1;
    },
    get cursor() {
      return i;
    },
  };
}

const BETS: SicboBet[] = [{ kind: 'big' }, { kind: 'small' }, { kind: 'triple' }, ...SICBO_TOTALS.map((total) => ({ kind: 'total' as const, total }))];

describe('sicbo', () => {
  it('pays totals at 0.99 ÷ chance, rounded to 2 decimals', () => {
    for (const t of SICBO_TOTALS) expect(SICBO_TOTAL_PAY[t]).toBe(r2(0.99 / (SICBO_COUNTS[t] / 216)));
    expect(sicboPay({ kind: 'big' })).toBe(r2(0.99 / (105 / 216)));
    expect(sicboPay({ kind: 'small' })).toBe(2.04);
    expect(sicboPay({ kind: 'triple' })).toBe(r2(0.99 / (6 / 216)));
    expect(sicboPay({ kind: 'triple' })).toBe(35.64);
  });

  it('enumerates all 216 rolls: every bet ≤ 99.17%, big/small 99.17%', () => {
    for (const bet of BETS) {
      let sum = 0;
      let wins = 0;
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) {
        const s = engine.start(dieRng([a, b, c]), bet);
        sum += s.outcome!.payoutMult;
        if (s.view.win) wins++;
      }
      const ev = sum / 216;
      expect(wins).toBe(sicboWays(bet));
      expect(ev).toBeLessThanOrEqual(0.9917);
      const c = rtpCases.find((x) => JSON.stringify(x.params) === JSON.stringify(bet));
      if (c) expect(c.expected).toBeCloseTo(ev, 10);
      if (bet.kind === 'big' || bet.kind === 'small') expect(ev).toBeCloseTo((105 / 216) * 2.04, 12);
      if (bet.kind === 'total') expect(ev).toBeLessThanOrEqual(0.9903);
      if (bet.kind === 'triple') expect(ev).toBeCloseTo(0.99, 10);
    }
  });

  it('big and small lose on triples', () => {
    expect(engine.start(dieRng([4, 4, 4]), { kind: 'big' }).outcome!.payoutMult).toBe(0);
    expect(engine.start(dieRng([3, 3, 3]), { kind: 'small' }).outcome!.payoutMult).toBe(0);
    expect(engine.start(dieRng([4, 4, 4]), { kind: 'triple' }).outcome!.payoutMult).toBe(35.64);
    expect(engine.start(dieRng([4, 4, 4]), { kind: 'total', total: 12 }).outcome!.payoutMult).toBe(8.55);
    expect(engine.start(dieRng([6, 5, 1]), { kind: 'big' }).outcome!.payoutMult).toBe(2.04);
    expect(engine.start(dieRng([1, 2, 1]), { kind: 'small' }).view).toMatchObject({ sum: 4, win: true, triple: false });
  });

  it('validates the bet', () => {
    for (const raw of [undefined, {}, { kind: 'odd' }, { kind: 'total' }, { kind: 'total', total: 3 }, { kind: 'total', total: 18 }, { kind: 'total', total: 9.5 }]) {
      expect(() => engine.parseParams(raw)).toThrow(EngineError);
    }
    expect(engine.parseParams({ kind: 'total', total: 9, x: 1 })).toEqual({ kind: 'total', total: 9 });
    expect(engine.maxPayoutMult({ kind: 'total', total: 4 })).toBe(71.28);
  });

  it('is deterministic and uses three floats', () => {
    const seeds = { serverSeed: 's', clientSeed: 'b', nonce: 8 };
    expect(replay(engine, seeds, { kind: 'big' })).toEqual(replay(engine, seeds, { kind: 'big' }));
    const rng = createRng('s', 'b', 9);
    const s = engine.start(rng, { kind: 'small' });
    expect(rng.cursor).toBe(3);
    for (const d of s.view.dice) expect(d >= 1 && d <= 6).toBe(true);
  });
});
