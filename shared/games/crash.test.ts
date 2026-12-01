import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import {
  CRASH_MAX, CRASH_TARGET_MAX, crashEndMs, crashMsFor, crashMultAt, crashPointFromFloat, crashWinChance, engine, rtpCases,
} from './crash';
import type { CrashState } from './crash';

const isBad = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof EngineError && e.code === 'BAD_INPUT';
  }
  return false;
};
/** Rng that returns the given floats in order. */
function fixed(values: number[]): Rng {
  let i = 0;
  return { next: () => values[i++], int: (n) => Math.floor(values[i++] * n), get cursor() { return i; } };
}
const TWO32 = 2 ** 32;

describe('crash curve', () => {
  it('starts at 1.00, reaches 2.00x in 4–6 s and caps at 20.00', () => {
    expect(crashMultAt(0)).toBe(1);
    expect(crashMultAt(-50)).toBe(1);
    const two = crashMsFor(2);
    expect(two).toBeGreaterThan(4000);
    expect(two).toBeLessThan(6000);
    expect(crashMultAt(crashMsFor(20))).toBe(20);
    expect(crashMultAt(10 ** 7)).toBe(CRASH_MAX);
    expect(crashMsFor(1)).toBe(0);
    expect(crashMsFor(20.5)).toBe(Number.POSITIVE_INFINITY);
  });

  it('is non-decreasing and always 2 decimals', () => {
    let prev = 1;
    for (let ms = 0; ms <= crashMsFor(20) + 50; ms++) {
      const m = crashMultAt(ms);
      expect(m).toBeGreaterThanOrEqual(prev);
      expect(Math.round(m * 100) / 100).toBe(m);
      prev = m;
    }
  });

  it('crashMsFor is the first millisecond the curve reaches each cent', () => {
    for (let c = 101; c <= 2000; c++) {
      const m = c / 100;
      const ms = crashMsFor(m);
      expect(crashMultAt(ms)).toBeGreaterThanOrEqual(m);
      expect(crashMultAt(ms - 1)).toBeLessThan(m);
    }
  });
});

describe('crash point', () => {
  it('1% of floats blow up at lift-off, nothing below 1.00, cap 20.00', () => {
    expect(crashPointFromFloat(0.99)).toBe(1);
    expect(crashPointFromFloat(0.999999)).toBe(1);
    expect(crashPointFromFloat(0.989)).toBe(1.01);
    expect(crashPointFromFloat(0)).toBe(20);
    expect(crashPointFromFloat(1e-9)).toBe(20);
    expect(crashPointFromFloat(0.99 / 20 - 1e-9)).toBe(20);
  });

  it('P(crash point > x) = 0.99 / x: the boundary float for every cent sits at 0.99 / x', () => {
    for (let c = 100; c < 2000; c++) {
      const x = c / 100;
      const edge = 0.99 / x;
      // Just below the edge the rocket survives x, at or above it it does not.
      expect(crashPointFromFloat(edge * (1 - 1e-12))).toBeGreaterThan(x);
      expect(crashPointFromFloat(Math.min(edge * (1 + 1e-12), 0.999999))).toBeLessThanOrEqual(x);
    }
  });

  it('exact EV of collecting at any cent is at most 0.99 (+ float grain)', () => {
    let max = 0;
    for (let c = 101; c <= CRASH_TARGET_MAX * 100; c++) {
      const x = c / 100;
      const p = Math.ceil(crashWinChance(x) * TWO32) / TWO32; // floats k/2^32 below 0.99/x
      max = Math.max(max, p * x);
    }
    expect(max).toBeLessThanOrEqual(0.99 + 1e-8);
    expect(crashWinChance(20)).toBe(0);
  });
});

describe('crash engine', () => {
  it('validates params', () => {
    expect(engine.parseParams(undefined)).toEqual({ target: null });
    expect(engine.parseParams({})).toEqual({ target: null });
    expect(engine.parseParams({ target: null })).toEqual({ target: null });
    expect(engine.parseParams({ target: 2 })).toEqual({ target: 2 });
    expect(engine.parseParams({ target: 2.3000000000000003 })).toEqual({ target: 2.3 });
    expect(engine.parseParams({ target: 1.01 })).toEqual({ target: 1.01 });
    expect(engine.parseParams({ target: 19.99 })).toEqual({ target: 19.99 });
    for (const bad of [{ target: 1 }, { target: 20 }, { target: 0 }, { target: '2' }, { target: Number.NaN }, { target: Infinity }, 'x', [1]]) {
      expect(isBad(() => engine.parseParams(bad))).toBe(true);
    }
    expect(engine.maxPayoutMult({ target: 3 })).toBe(3);
    expect(engine.maxPayoutMult({ target: null })).toBe(20);
  });

  it('validates actions', () => {
    expect(engine.parseAction!({ type: 'end' })).toEqual({ type: 'end' });
    expect(engine.parseAction!({ type: 'cashout', at: 1.5 })).toEqual({ type: 'cashout', at: 1.5 });
    for (const bad of [null, {}, { type: 'cashout' }, { type: 'cashout', at: 0.5 }, { type: 'cashout', at: 25 }, { type: 'jump' }]) {
      expect(isBad(() => engine.parseAction!(bad))).toBe(true);
    }
  });

  it('start hides the crash point and consumes one float', () => {
    const rng = createRng('srv', 'cli', 3);
    const step = engine.start(rng, { target: 2 });
    expect(step.done).toBe(false);
    expect(step.view).toEqual({ target: 2 });
    expect(rng.cursor).toBe(1);
    expect(step.state.crashPoint).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(step.view)).not.toContain('crash');
  });

  it('settles a cash-out strictly below the crash point', () => {
    const s = (u: number, target: number | null = null) => engine.start(fixed([u]), { target }).state; // u = 0.33 → 3.00
    expect(s(0.33).crashPoint).toBe(3);
    const win = engine.act!(fixed([]), s(0.33), { type: 'cashout', at: 2.99 });
    expect(win.done).toBe(true);
    expect(win.outcome!.payoutMult).toBe(2.99);
    expect(win.view).toEqual({ target: null, crashPoint: 3, cashedOutAt: 2.99 });
    const tie = engine.act!(fixed([]), s(0.33), { type: 'cashout', at: 3 });
    expect(tie.outcome!.payoutMult).toBe(0);
    expect(tie.view.cashedOutAt).toBeNull();
    expect(engine.act!(fixed([]), s(0.33), { type: 'cashout', at: 1 }).outcome!.payoutMult).toBe(1);
    // Lift-off crash: even an instant collect loses.
    expect(engine.act!(fixed([]), s(0.995), { type: 'cashout', at: 1 }).outcome!.payoutMult).toBe(0);
  });

  it('end pays the target only when it is below the crash point; a late cash-out counts as the target', () => {
    const s = (target: number | null) => engine.start(fixed([0.33]), { target }).state;
    expect(engine.act!(fixed([]), s(2.5), { type: 'end' }).outcome!.payoutMult).toBe(2.5);
    expect(engine.act!(fixed([]), s(3), { type: 'end' }).outcome!.payoutMult).toBe(0);
    expect(engine.act!(fixed([]), s(null), { type: 'end' }).outcome!.payoutMult).toBe(0);
    expect(engine.act!(fixed([]), s(2.5), { type: 'cashout', at: 2.8 }).outcome!.payoutMult).toBe(2.5);
    expect(engine.act!(fixed([]), s(2.5), { type: 'cashout', at: 2.2 }).outcome!.payoutMult).toBe(2.2);
  });

  it('crashEndMs: auto-collect time when the target is below the crash point, else the crash time', () => {
    const st = (crashPoint: number, target: number | null): CrashState => ({ crashPoint, target });
    expect(crashEndMs(st(3, 2))).toBe(crashMsFor(2));
    expect(crashEndMs(st(3, 3))).toBe(crashMsFor(3));
    expect(crashEndMs(st(3, null))).toBe(crashMsFor(3));
    expect(crashEndMs(st(1, 2))).toBe(0);
  });

  it('replays deterministically', () => {
    const seeds = { serverSeed: 'srv-seed', clientSeed: 'player', nonce: 42 };
    const a = replay(engine, seeds, { target: 1.5 }, [{ type: 'end' }]);
    const b = replay(engine, seeds, { target: 1.5 }, [{ type: 'end' }]);
    expect(a).toEqual(b);
    expect(a.done).toBe(true);
    const c = replay(engine, seeds, {}, [{ type: 'cashout', at: 1.2 }]);
    expect(c.view.crashPoint).toBe(a.view.crashPoint);
  });

  it('simulated RTP matches 0.99 for the listed cases', () => {
    const rng = createRng('sim-crash', 'g1', 0);
    const N = 200_000;
    let paid = 0;
    for (let i = 0; i < N; i++) {
      const st = engine.start(rng, { target: 2 });
      paid += engine.act!(rng, st.state, { type: 'end' }).outcome!.payoutMult;
    }
    const rtp = paid / N;
    expect(Math.abs(rtp - 0.99)).toBeLessThan(0.01); // ~4.5 standard errors
    expect(rtpCases.length).toBeGreaterThan(0);
    for (const c of rtpCases) expect(c.expected).toBeLessThanOrEqual(0.99);
  });
});
