import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { replay } from '../engine';
import type { HiloView } from './hilo';
import { engine, HILO_MAX_MULT, hiloStepMult, hiloWins, rtpCases } from './hilo';

function fastRng(seed: number): Rng {
  let s = seed >>> 0;
  let cursor = 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    cursor++;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n), get cursor() { return cursor; } };
}

/** Rng whose int(52) calls return these card codes. */
function cards(codes: number[]): Rng {
  let i = 0;
  return { next: () => 0, int: () => codes[i++], get cursor() { return i; } };
}
const code = (rank: number, suit = 0) => suit * 13 + rank - 1;

describe('hilo engine', () => {
  it('is deterministic for the same seeds and actions', () => {
    const seeds = { serverSeed: 'hl', clientSeed: 'c', nonce: 1 };
    const acts = [{ type: 'hi' }, { type: 'lo' }, { type: 'hi' }];
    const a = replay(engine, seeds, {}, acts);
    const b = replay(engine, seeds, {}, acts);
    expect(a.view).toEqual(b.view);
    expect(a.done).toBe(b.done);
  });

  it('validates actions', () => {
    expect(() => engine.parseAction!({ type: 'up' })).toThrow();
    expect(engine.parseAction!({ type: 'cashout' })).toEqual({ type: 'cashout' });
    const s = engine.start(cards([code(13)]), {});
    expect(s.view.hi).toBeNull(); // nothing is higher than K
    expect(() => engine.act!(cards([]), s.state, { type: 'hi' })).toThrow();
    expect(() => engine.act!(cards([]), s.state, { type: 'cashout' })).toThrow(); // must win once first
    const a = engine.start(cards([code(1)]), {});
    expect(a.view.lo).toBeNull(); // nothing is lower than A
    expect(() => engine.act!(cards([]), a.state, { type: 'lo' })).toThrow();
  });

  it('prices each guess on 12 outcomes (same rank is redrawn)', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((k) => hiloStepMult(13 - k, 'hi'))).toEqual(
      [11.88, 5.94, 3.96, 2.97, 2.38, 1.98, 1.7, 1.49, 1.32, 1.19, 1.08, 0.99],
    );
    for (let r = 1; r <= 13; r++) {
      for (const g of ['hi', 'lo'] as const) {
        const k = hiloWins(r, g);
        if (k === 0) continue;
        const ev = (k / 12) * hiloStepMult(r, g);
        expect(ev).toBeGreaterThanOrEqual(0.99);
        expect(ev).toBeLessThan(0.9934);
      }
    }
  });

  it('plays a round: win, push, win, cash out', () => {
    let s = engine.start(cards([code(7)]), {});
    expect(s.view.hi).toEqual({ chance: 0.5, stepMult: 1.98, nextMult: 1.98 });
    s = engine.act!(cards([code(10)]), s.state, { type: 'hi' });
    expect(s.view.mult).toBe(1.98);
    expect(s.view.level).toBe(1);
    // same rank: push, nothing changes but the card
    s = engine.act!(cards([code(10, 2)]), s.state, { type: 'lo' });
    expect(s.done).toBe(false);
    expect(s.view.mult).toBe(1.98);
    expect(s.view.level).toBe(1);
    expect(s.view.card).toEqual({ rank: 10, suit: 2 });
    expect(s.view.history.at(-1)!.result).toBe('push');
    s = engine.act!(cards([code(4)]), s.state, { type: 'lo' }); // 9 of 12 win → 1.32
    expect(s.view.mult).toBe(2.61); // round(1.98 × 1.32) = 2.6136 → 2.61
    s = engine.act!(cards([]), s.state, { type: 'cashout' });
    expect(s.done).toBe(true);
    expect(s.outcome!.payoutMult).toBe(2.61);
    expect(s.outcome!.summary).toBe('連過 2 關 · 領取 2.61x');
    expect(s.view.history.map((h) => h.result)).toEqual(['start', 'win', 'push', 'win']);
  });

  it('loses on a wrong guess and caps at the limit', () => {
    let s = engine.start(cards([code(5)]), {});
    s = engine.act!(cards([code(3)]), s.state, { type: 'hi' });
    expect(s.done).toBe(true);
    expect(s.outcome!.payoutMult).toBe(0);
    expect(s.view.end).toBe('lose');
    // Q → hi wins only on K: 11.88 per step; two steps 141.13 → capped
    s = engine.start(cards([code(12)]), {});
    s = engine.act!(cards([code(13)]), s.state, { type: 'hi' });
    expect(s.view.mult).toBe(11.88);
    s = engine.act!(cards([code(2)]), s.state, { type: 'lo' }); // K → lo wins on 12 of 12
    s = engine.act!(cards([code(13, 1)]), s.state, { type: 'hi' }); // 2 → hi 11 of 12 → 1.08
    expect(s.done).toBe(false);
    s = engine.start(cards([code(12)]), {});
    s = engine.act!(cards([code(13)]), s.state, { type: 'hi' });
    s = engine.act!(cards([code(12, 1)]), s.state, { type: 'lo' }); // K → Q at 0.99 → 11.76
    s = engine.act!(cards([code(13, 2)]), s.state, { type: 'hi' }); // Q → K at 11.88 → 139.71 → cap
    expect(s.done).toBe(true);
    expect(s.view.end).toBe('limit');
    expect(s.outcome!.payoutMult).toBe(HILO_MAX_MULT);
    expect(engine.maxPayoutMult({})).toBe(HILO_MAX_MULT);
  });

  it('keeps nothing about future cards (one float per card, none ahead)', () => {
    const rng = createRng('hl-hidden', 'c', 0);
    let s = engine.start(rng, {});
    expect(rng.cursor).toBe(1);
    const stateKeys = Object.keys(s.state as object).sort();
    expect(stateKeys).toEqual(['cur', 'end', 'history', 'level', 'multC']);
    let guard = 0;
    while (!s.done && guard++ < 30) {
      const before = rng.cursor;
      const v = s.view as HiloView;
      s = engine.act!(rng, s.state, { type: (v.hi?.chance ?? 0) >= (v.lo?.chance ?? 0) ? 'hi' : 'lo' });
      expect(rng.cursor).toBe(before + 1);
    }
  });

  it('no strategy beats 99.33%: exact optimal play over every multiplier and card', () => {
    // V(m, r): best value with total multiplier m (cents) and current rank r after ≥ 1 win.
    const MAX = HILO_MAX_MULT * 100;
    const step = (k: number) => Math.round(1188 / k);
    const V = new Float64Array((MAX + 1) * 14);
    for (let m = 0; m <= MAX; m++) for (let r = 1; r <= 13; r++) V[m * 14 + r] = m;
    const cont = (m: number, r: number) => {
      let best = 0;
      for (const hi of [true, false]) {
        const k = hi ? 13 - r : r - 1;
        if (k === 0) continue;
        const nm = Math.min(MAX, Math.round((m * step(k)) / 100));
        let sum = 0;
        for (let k2 = 1; k2 <= k; k2++) {
          const nr = hi ? r + k2 : r - k2;
          sum += nm >= MAX ? MAX : V[nm * 14 + nr];
        }
        best = Math.max(best, sum / 12);
      }
      return best;
    };
    for (let it = 0; it < 200; it++) {
      let delta = 0;
      for (let m = 1; m < MAX; m++) for (let r = 1; r <= 13; r++) {
        const v = Math.max(m, cont(m, r));
        const i = m * 14 + r;
        if (v > V[i] + 1e-12) {
          delta = Math.max(delta, v - V[i]);
          V[i] = v;
        }
      }
      if (delta < 1e-9) break;
    }
    // The first guess is forced (no cash out at level 0).
    let best = 0;
    for (let r = 1; r <= 13; r++) best += cont(100, r) / 13 / 100;
    console.log(`hilo optimal-play RTP ${best.toFixed(5)}`);
    expect(best).toBeLessThan(1);
    expect(best).toBeLessThan(0.9934);
  }, 30_000);

  it('simulated policies match their expected RTP', () => {
    const rng = fastRng(99);
    for (const c of rtpCases) {
      let paid = 0;
      const N = 150_000;
      for (let i = 0; i < N; i++) {
        let s = engine.start(rng, {});
        let n = 0;
        while (!s.done) s = engine.act!(rng, s.state, engine.parseAction!(c.policy!(s.view, n++)));
        paid += s.outcome!.payoutMult;
      }
      console.log(`hilo ${c.label}: ${(paid / N).toFixed(4)}`);
      expect(paid / N).toBeLessThan(1);
      expect(Math.abs(paid / N - c.expected!)).toBeLessThan(0.012);
    }
  }, 30_000);
});

describe('hilo skip', () => {
  it('swaps the card without changing the multiplier, replays, and is limited per round', async () => {
    const { engine, HILO_MAX_SKIPS } = await import('./hilo');
    const { createRng } = await import('../fair');
    const { replay } = await import('../engine');
    const seeds = { serverSeed: 'skip-seed', clientSeed: 'c', nonce: 3 };
    const rng = createRng(seeds.serverSeed, seeds.clientSeed, seeds.nonce);
    let step = engine.start(rng, {});
    const first = step.view.card;
    step = engine.act!(rng, step.state, { type: 'skip' });
    expect(step.done).toBe(false);
    expect(step.view.mult).toBe(1);
    expect(step.view.level).toBe(0);
    expect(step.view.skipsLeft).toBe(HILO_MAX_SKIPS - 1);
    expect(step.view.history.at(-1)?.result).toBe('skip');
    expect(step.view.card).not.toBe(first);
    expect(replay(engine, seeds, {}, [{ type: 'skip' }]).view).toEqual(step.view);
    let s = step;
    for (let i = 1; i < HILO_MAX_SKIPS; i++) s = engine.act!(rng, s.state, { type: 'skip' });
    expect(s.view.skipsLeft).toBe(0);
    expect(() => engine.act!(rng, s.state, { type: 'skip' })).toThrow();
  });

  it('keeps counting skips after a correct guess', async () => {
    const { engine, HILO_MAX_SKIPS } = await import('./hilo');
    const { createRng } = await import('../fair');
    let checked = 0;
    for (let n = 0; n < 60 && checked < 3; n++) {
      const rng = createRng('skip-win', 'c', n);
      let s = engine.act!(rng, engine.start(rng, {}).state, { type: 'skip' });
      s = engine.act!(rng, s.state, { type: s.view.card.rank <= 7 ? 'hi' : 'lo' });
      if (s.done || s.view.history.at(-1)?.result !== 'win') continue;
      expect(s.view.skipsLeft).toBe(HILO_MAX_SKIPS - 1);
      checked++;
    }
    expect(checked).toBe(3);
  });
});
