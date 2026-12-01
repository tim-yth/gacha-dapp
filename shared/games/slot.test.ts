import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { engine, evaluateGrid, lineWin, rtpCases, SLOT_LINES, SLOT_MAX_MULT, SLOT_PAY, SLOT_WEIGHTS } from './slot';

/** Rng whose floats pick the given symbol indexes through pickWeighted (centre of each weight band). */
function symbolsRng(symbols: number[]): Rng {
  const cum: number[] = [];
  SLOT_WEIGHTS.reduce((a, w) => (cum.push(a), a + w), 0);
  let i = 0;
  return {
    next: () => (cum[symbols[i]] + SLOT_WEIGHTS[symbols[i++]] / 2) / 100,
    int: () => {
      throw new Error('slot uses next() only');
    },
    get cursor() {
      return i;
    },
  };
}

describe('slot', () => {
  it('is deterministic and draws 15 cells reel by reel', () => {
    const seeds = { serverSeed: 'srv', clientSeed: 'cli', nonce: 9 };
    expect(replay(engine, seeds, {})).toEqual(replay(engine, seeds, {}));
    const rng = createRng('a', 'b', 1);
    const step = engine.start(rng, engine.parseParams(undefined));
    expect(rng.cursor).toBe(15);
    expect(step.view.grid).toHaveLength(5);
    for (const col of step.view.grid) {
      expect(col).toHaveLength(3);
      for (const s of col) expect(s >= 0 && s < 7).toBe(true);
    }
    // order: reel 0 rows 0..2, then reel 1 …
    const seq = Array.from({ length: 15 }, (_, i) => i % 7);
    const g = engine.start(symbolsRng(seq), {}).view.grid;
    expect(g[0]).toEqual([0, 1, 2]);
    expect(g[1]).toEqual([3, 4, 5]);
    expect(g[4]).toEqual([5, 6, 0]);
  });

  it('keeps the legacy paytable, weights and lines', () => {
    expect(SLOT_WEIGHTS).toEqual([30, 25, 18, 12, 8, 5, 2]);
    expect(SLOT_PAY).toEqual([
      [0.6, 2.41, 8.44], [0.6, 2.41, 8.44], [1.81, 4.82, 18.09], [3.62, 9.65, 36.18],
      [6.03, 18.09, 84.41], [18.09, 48.24, 192.94], [48.24, 192.94, 844.13],
    ]);
    expect(SLOT_LINES).toHaveLength(10);
    expect(SLOT_MAX_MULT).toBe(8441.3);
  });

  it('pays runs from the left only', () => {
    expect(lineWin([6, 6, 6, 6, 6])).toEqual({ symbol: 6, count: 5, pay: 844.13 });
    expect(lineWin([0, 0, 0, 1, 0])).toEqual({ symbol: 0, count: 3, pay: 0.6 });
    expect(lineWin([5, 5, 5, 5, 1])).toEqual({ symbol: 5, count: 4, pay: 48.24 });
    expect(lineWin([0, 0, 1, 0, 0])).toBeNull();
    expect(lineWin([1, 0, 0, 0, 0])).toBeNull();
    // all cherries: every line pays 5 in a row
    const cherries = Array.from({ length: 5 }, () => [0, 0, 0]);
    expect(evaluateGrid(cherries)).toMatchObject({ mult: 84.4 });
    // middle row of sevens only
    const mid = Array.from({ length: 5 }, (_, r) => [r % 2 ? 1 : 2, 5, r % 2 ? 2 : 1]);
    const ev = evaluateGrid(mid);
    expect(ev.wins.map((w) => w.line)).toEqual([1]);
    expect(ev.mult).toBe(192.94);
    // multi-line wins add up in cents
    const step = engine.start(symbolsRng([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]), {});
    expect(step.outcome!.payoutMult).toBe(step.view.wins.reduce((s, w) => Math.round((s + w.pay) * 100) / 100, 0));
  });

  it('has an exact RTP of 98.94% (enumerating every line, ×10 lines)', () => {
    const p = SLOT_WEIGHTS.map((w) => w / 100);
    let lineEv = 0;
    for (let code = 0; code < 7 ** 5; code++) {
      let x = code;
      let prob = 1;
      const seq: number[] = [];
      for (let i = 0; i < 5; i++) {
        seq.push(x % 7);
        prob *= p[x % 7];
        x = Math.floor(x / 7);
      }
      lineEv += prob * (lineWin(seq)?.pay ?? 0);
    }
    const rtp = lineEv * SLOT_LINES.length;
    expect(rtp).toBeLessThanOrEqual(0.99);
    expect(rtp).toBeCloseTo(0.98942, 5);
    expect(rtpCases[0].expected).toBeCloseTo(rtp, 4);
  });

  it('simulates close to the exact RTP', () => {
    let sum = 0;
    const N = 20000;
    for (let nonce = 0; nonce < N; nonce++) sum += engine.start(createRng('sim', 'slot', nonce), {}).outcome!.payoutMult;
    expect(Math.abs(sum / N - 0.9894)).toBeLessThan(0.06);
  });
});
