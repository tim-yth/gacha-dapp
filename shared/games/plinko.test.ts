import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { PLINKO_RISKS, PLINKO_ROWS, engine, plinkoRtp, plinkoSlotChance, plinkoTable, rtpCases } from './plinko';
import type { PlinkoRisk, PlinkoRows } from './plinko';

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

// Legacy tables for 12 and 16 rows (src/data.ts, unchanged) — the port must match them exactly.
const LEGACY: Record<string, number[]> = {
  '12low': [6.38, 2.32, 1.51, 1.28, 1.16, 0.87, 0.75, 0.87, 1.16, 1.28, 1.51, 2.32, 6.38],
  '12med': [14.03, 4.21, 2.24, 1.68, 1.4, 0.7, 0.42, 0.7, 1.4, 1.68, 2.24, 4.21, 14.03],
  '12high': [20, 5.75, 2.84, 2.01, 1.6, 0.56, 0.16, 0.56, 1.6, 2.01, 2.84, 5.75, 20],
  '16low': [11.11, 3.92, 1.96, 1.57, 1.37, 1.31, 0.98, 0.85, 0.85, 0.85, 0.98, 1.31, 1.37, 1.57, 1.96, 3.92, 11.11],
  '16med': [20, 9.62, 3.85, 2.69, 2.12, 1.92, 0.96, 0.58, 0.58, 0.58, 0.96, 1.92, 2.12, 2.69, 3.85, 9.62, 20],
  '16high': [20, 16.4, 6.09, 4.02, 2.99, 2.65, 0.93, 0.26, 0.26, 0.26, 0.93, 2.65, 2.99, 4.02, 6.09, 16.4, 20],
};

describe('plinko tables', () => {
  it('12 and 16 rows match legacy exactly', () => {
    for (const rows of [12, 16] as PlinkoRows[]) for (const risk of PLINKO_RISKS) expect(plinkoTable(rows, risk)).toEqual(LEGACY[rows + risk]);
  });

  it('8 rows: 9 symmetric slots (legacy had 11 values for 9 slots)', () => {
    expect(plinkoTable(8, 'low')).toEqual([3.08, 1.42, 1.14, 0.99, 0.71, 0.99, 1.14, 1.42, 3.08]);
    expect(plinkoTable(8, 'med')).toEqual([4.99, 1.81, 1.27, 1, 0.45, 1, 1.27, 1.81, 4.99]);
    expect(plinkoTable(8, 'high')).toEqual([6.06, 2.03, 1.34, 1, 0.31, 1, 1.34, 2.03, 6.06]);
  });

  it('every table has rows + 1 slots, is symmetric and within 0.1–20', () => {
    for (const rows of PLINKO_ROWS) for (const risk of PLINKO_RISKS) {
      const t = plinkoTable(rows, risk);
      expect(t.length).toBe(rows + 1);
      expect([...t].reverse()).toEqual(t);
      for (const m of t) {
        expect(m).toBeGreaterThanOrEqual(0.1);
        expect(m).toBeLessThanOrEqual(20);
      }
    }
  });

  it('exact RTP is within the advertised 98.80%–99.08% for all 9 combinations', () => {
    for (const rows of PLINKO_ROWS) for (const risk of PLINKO_RISKS) {
      const rtp = plinkoRtp(rows, risk);
      expect(rtp).toBeGreaterThanOrEqual(0.988 - 1e-9);
      expect(rtp).toBeLessThanOrEqual(0.9908 + 1e-9);
    }
  });
});

describe('plinko engine', () => {
  it('validates params', () => {
    expect(engine.parseParams({ rows: 12, risk: 'med' })).toEqual({ rows: 12, risk: 'med' });
    for (const bad of [{}, { rows: 10, risk: 'low' }, { rows: 8, risk: 'max' }, { rows: '8', risk: 'low' }, null]) {
      expect(isBad(() => engine.parseParams(bad))).toBe(true);
    }
    expect(engine.maxPayoutMult({ rows: 16, risk: 'high' })).toBe(20);
    expect(engine.maxPayoutMult({ rows: 8, risk: 'low' })).toBe(3.08);
  });

  it('one float per row; < 0.5 bounces right; slot = number of rights', () => {
    const rng = fixed([0.1, 0.9, 0.4999, 0.5, 0.2, 0.7, 0.3, 0.6]);
    const s = engine.start(rng, { rows: 8, risk: 'med' });
    expect(rng.cursor).toBe(8);
    expect(s.view.path).toEqual([true, false, true, false, true, false, true, false]);
    expect(s.view.slot).toBe(4);
    expect(s.outcome!.payoutMult).toBe(plinkoTable(8, 'med')[4]);
    expect(s.done).toBe(true);
  });

  it('enumerating every path reproduces the binomial slot chances and the exact RTP', () => {
    for (const rows of PLINKO_ROWS) {
      const count = new Array(rows + 1).fill(0);
      for (let bits = 0; bits < 2 ** rows; bits++) {
        const floats = Array.from({ length: rows }, (_, r) => ((bits >> r) & 1 ? 0.25 : 0.75));
        count[engine.start(fixed(floats), { rows, risk: 'low' }).view.slot]++;
      }
      for (let k = 0; k <= rows; k++) expect(count[k] / 2 ** rows).toBeCloseTo(plinkoSlotChance(rows, k), 12);
      for (const risk of PLINKO_RISKS) {
        const t = plinkoTable(rows, risk);
        const ev = count.reduce((s, c, k) => s + (c / 2 ** rows) * t[k], 0);
        expect(ev).toBeCloseTo(plinkoRtp(rows, risk), 12);
        expect(ev).toBeLessThan(1);
      }
    }
  });

  it('replays deterministically and simulates near the exact RTP', () => {
    const seeds = { serverSeed: 'plinko', clientSeed: 'c', nonce: 3 };
    expect(replay(engine, seeds, { rows: 16, risk: 'high' })).toEqual(replay(engine, seeds, { rows: 16, risk: 'high' }));
    const rng = createRng('sim-plinko', 'g1', 0);
    const N = 100_000;
    const check = (rows: PlinkoRows, risk: PlinkoRisk) => {
      let paid = 0;
      for (let i = 0; i < N; i++) paid += engine.start(rng, { rows, risk }).outcome!.payoutMult;
      expect(Math.abs(paid / N - plinkoRtp(rows, risk))).toBeLessThan(0.015);
    };
    check(8, 'med');
    check(12, 'low');
    expect(rtpCases.length).toBe(9);
  });
});
