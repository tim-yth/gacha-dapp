// Plinko (彈珠掉落): pick rows (8/12/16) and risk (low/med/high); the ball takes one left/right
// bounce per row (one float each: < 0.5 = right) and lands in slot = number of rights.
// Payout = plinkoTable(rows, risk)[slot]. Tables are calibrated as legacy: base table → risk
// shaping (low pulls toward 1, high pushes outward) → clamp to [0.1, 20] → scale so the binomial
// expectation is 0.99 → round to the cent. Exact RTP 98.80%–99.05% depending on rows and risk.
//
// Legacy bug fixed: the 8-row base had 11 values (a 10-row table) while 8 rows only reach 9 slots,
// so two labelled slots were unreachable and the paid table was lopsided (left edge 5.39x, right
// edge 1.37x at medium risk). The 8-row base now has 9 symmetric values: the two 1.0 entries next
// to the centre are dropped, everything else and the calibration are unchanged.
import type { GameEngine, RtpCase } from '../engine';
import { bad } from '../engine';

export type PlinkoRows = 8 | 12 | 16;
export type PlinkoRisk = 'low' | 'med' | 'high';

export const PLINKO_ROWS: PlinkoRows[] = [8, 12, 16];
export const PLINKO_RISKS: PlinkoRisk[] = ['low', 'med', 'high'];
export const PLINKO_RISK_LABEL: Record<PlinkoRisk, string> = { low: '低', med: '中', high: '高' };

const PLINKO_BASE: Record<PlinkoRows, number[]> = {
  8: [5.5, 2, 1.4, 1.1, 0.5, 1.1, 1.4, 2, 5.5],
  12: [10, 3, 1.6, 1.2, 1, 0.5, 0.3, 0.5, 1, 1.2, 1.6, 3, 10],
  16: [16, 5, 2, 1.4, 1.1, 1, 0.5, 0.3, 0.3, 0.3, 0.5, 1, 1.1, 1.4, 2, 5, 16],
};

export interface PlinkoParams {
  rows: PlinkoRows;
  risk: PlinkoRisk;
}
export interface PlinkoView {
  rows: PlinkoRows;
  risk: PlinkoRisk;
  /** One entry per row: true = bounced right. */
  path: boolean[];
  /** Landing slot, 0…rows (= number of right bounces). */
  slot: number;
  multiplier: number;
}

/** Probability of landing in slot k after `rows` fair bounces. */
export function plinkoSlotChance(rows: number, k: number): number {
  if (k < 0 || k > rows) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (rows - i)) / (i + 1);
  return r * Math.pow(0.5, rows);
}

/** Payout per slot (rows + 1 entries, symmetric). */
export function plinkoTable(rows: PlinkoRows, risk: PlinkoRisk): number[] {
  const base = PLINKO_BASE[rows];
  const f = risk === 'low' ? 0.5 : risk === 'high' ? 1.3 : 1;
  const shaped = base.map((v) => Math.min(20, Math.max(0.1, 1 + (v - 1) * f)));
  let e = 0;
  for (let k = 0; k <= rows; k++) e += plinkoSlotChance(rows, k) * shaped[k];
  const s = 0.99 / e;
  return shaped.map((v) => Math.round(Math.min(20, v * s) * 100) / 100);
}

/** Exact return to player for a rows/risk combination. */
export function plinkoRtp(rows: PlinkoRows, risk: PlinkoRisk): number {
  const t = plinkoTable(rows, risk);
  let e = 0;
  for (let k = 0; k <= rows; k++) e += plinkoSlotChance(rows, k) * t[k];
  return e;
}

export const engine: GameEngine<PlinkoParams, PlinkoView, never, PlinkoView> = {
  id: 'plinko',
  parseParams(raw) {
    const p = raw as { rows?: unknown; risk?: unknown } | null;
    const rows = p?.rows;
    const risk = p?.risk;
    if (rows !== 8 && rows !== 12 && rows !== 16) bad('排數只能選 8、12 或 16。');
    if (risk !== 'low' && risk !== 'med' && risk !== 'high') bad('風險只能選低、中或高。');
    return { rows, risk };
  },
  start(rng, { rows, risk }) {
    const path: boolean[] = [];
    let slot = 0;
    for (let r = 0; r < rows; r++) {
      const right = rng.next() < 0.5;
      path.push(right);
      if (right) slot++;
    }
    const multiplier = plinkoTable(rows, risk)[slot];
    const view: PlinkoView = { rows, risk, path, slot, multiplier };
    return {
      state: view,
      view,
      stakeUnits: 1,
      done: true,
      outcome: { payoutMult: multiplier, summary: `落在 ${multiplier.toFixed(2)}x · ${rows} 排${PLINKO_RISK_LABEL[risk]}風險` },
    };
  },
  maxPayoutMult({ rows, risk }) {
    return Math.max(...plinkoTable(rows, risk));
  },
};

export const rtpCases: RtpCase[] = PLINKO_ROWS.flatMap((rows) =>
  PLINKO_RISKS.map((risk) => ({
    label: `${rows} 排 · ${PLINKO_RISK_LABEL[risk]}風險`,
    params: { rows, risk },
    expected: plinkoRtp(rows, risk),
  })),
);
