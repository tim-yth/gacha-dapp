import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import type { RouletteBet } from './roulette';
import { betCovers, betPay, betWins, colorOf, engine, RED_NUMBERS, rtpCases, settle, WHEEL_ORDER } from './roulette';

/** Rng that returns scripted integers from int() (and value/n from next()). */
function scripted(ints: number[]): Rng {
  let i = 0;
  return {
    next: () => ints[i++] / 37,
    int: (n: number) => {
      const v = ints[i++];
      if (v === undefined || v >= n) throw new Error(`script exhausted or out of range at ${i}`);
      return v;
    },
    get cursor() {
      return i;
    },
  };
}

const ALL_BETS: RouletteBet[] = [
  { kind: 'red' }, { kind: 'black' }, { kind: 'odd' }, { kind: 'even' }, { kind: 'low' }, { kind: 'high' },
  { kind: 'dozen', dozen: 1 }, { kind: 'dozen', dozen: 2 }, { kind: 'dozen', dozen: 3 },
  ...Array.from({ length: 37 }, (_, num) => ({ kind: 'straight' as const, num })),
];

const badInput = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(EngineError);
    expect((e as EngineError).code).toBe('BAD_INPUT');
    return;
  }
  throw new Error('expected BAD_INPUT');
};

describe('roulette', () => {
  it('is deterministic for the same seeds', () => {
    const seeds = { serverSeed: 's1', clientSeed: 'c1', nonce: 3 };
    const a = replay(engine, seeds, { kind: 'red' });
    const b = replay(engine, seeds, { kind: 'red' });
    expect(a).toEqual(b);
    const numbers = new Set(Array.from({ length: 60 }, (_, nonce) => replay(engine, { ...seeds, nonce }, { kind: 'red' }).view.number));
    expect(numbers.size).toBeGreaterThan(20);
  });

  it('draws one pocket with one float', () => {
    const rng = createRng('s', 'c', 1);
    const step = engine.start(rng, engine.parseParams({ kind: 'black' }));
    expect(rng.cursor).toBe(1);
    expect(step.done).toBe(true);
    expect(step.view.number).toBeGreaterThanOrEqual(0);
    expect(step.view.number).toBeLessThanOrEqual(36);
    for (let n = 0; n <= 36; n++) expect(engine.start(scripted([n]), { kind: 'straight', num: n }).view).toMatchObject({ number: n, win: true, mult: 36 });
  });

  it('validates params', () => {
    for (const raw of [undefined, null, 5, {}, { kind: 'blue' }, { kind: 'dozen', dozen: 4 }, { kind: 'dozen' }, { kind: 'straight', num: 37 }, { kind: 'straight', num: -1 }, { kind: 'straight', num: 1.5 }, { kind: 'straight', num: '5' }]) {
      badInput(() => engine.parseParams(raw));
    }
    expect(engine.parseParams({ kind: 'red', extra: 1 })).toEqual({ kind: 'red' });
    expect(engine.parseParams({ kind: 'dozen', dozen: 3 })).toEqual({ kind: 'dozen', dozen: 3 });
    expect(engine.parseParams({ kind: 'straight', num: 0 })).toEqual({ kind: 'straight', num: 0 });
  });

  it('uses the standard European layout and colours', () => {
    expect([...WHEEL_ORDER].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, i) => i));
    expect(RED_NUMBERS).toHaveLength(18);
    expect(colorOf(0)).toBe('green');
    for (let i = 1; i < WHEEL_ORDER.length; i++) {
      // colours alternate around the wheel after the zero
      if (i > 1) expect(colorOf(WHEEL_ORDER[i])).not.toBe(colorOf(WHEEL_ORDER[i - 1]));
    }
  });

  it('pays the standard table', () => {
    expect(betPay({ kind: 'red' })).toBe(2);
    expect(betPay({ kind: 'dozen', dozen: 1 })).toBe(3);
    expect(betPay({ kind: 'straight', num: 7 })).toBe(36);
    expect(betWins({ kind: 'red' }, 1)).toBe(true);
    expect(betWins({ kind: 'red' }, 2)).toBe(false);
    expect(betWins({ kind: 'black' }, 2)).toBe(true);
    for (const kind of ['red', 'black', 'odd', 'even', 'low', 'high'] as const) expect(betWins({ kind }, 0)).toBe(false);
    expect(betWins({ kind: 'low' }, 18)).toBe(true);
    expect(betWins({ kind: 'low' }, 19)).toBe(false);
    expect(betWins({ kind: 'high' }, 19)).toBe(true);
    expect(betCovers({ kind: 'dozen', dozen: 2 })).toEqual(Array.from({ length: 12 }, (_, i) => 13 + i));
    expect(settle({ kind: 'red' }, 0).outcome).toMatchObject({ payoutMult: 0 });
    expect(settle({ kind: 'red' }, 3).outcome).toMatchObject({ payoutMult: 2 });
    expect(settle({ kind: 'straight', num: 0 }, 0).outcome?.summary).toContain('綠 0');
  });

  it('returns exactly 36/37 for every bet (enumeration)', () => {
    for (const bet of ALL_BETS) {
      let sum = 0;
      for (let n = 0; n <= 36; n++) sum += engine.start(scripted([n]), bet).outcome!.payoutMult;
      expect(sum / 37).toBeCloseTo(36 / 37, 12);
      expect(engine.maxPayoutMult(bet)).toBe(betPay(bet));
    }
  });

  it('exports RTP cases at or below 1', () => {
    expect(rtpCases.length).toBeGreaterThan(5);
    for (const c of rtpCases) {
      expect(c.expected).toBeLessThanOrEqual(1);
      expect(() => engine.parseParams(c.params)).not.toThrow();
    }
  });
});
