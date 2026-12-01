// Sic bo — three dice, one bet per roll (as the legacy UI). Every pay is
// 0.99 ÷ chance, rounded to 2 decimals:
//   big 11–17 / small 4–10, any triple loses these (105/216) → 2.04x, RTP 99.17%;
//   any triple (三同，任一點數, 6/216) → 35.64x, RTP 99.00%;
//   exact total 4–17 → RTP 98.96%–99.03%.
// Legacy fix (2026-12-01, lead approved): legacy paid big/small 1.98x as if the
// chance were 1/2, which returned only 96.25%.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';
import type { Rng } from '../fair';

export type SicboBet = { kind: 'big' } | { kind: 'small' } | { kind: 'triple' } | { kind: 'total'; total: number };
export type SicboParams = SicboBet;

export interface SicboView {
  bet: SicboBet;
  dice: [number, number, number];
  sum: number;
  triple: boolean;
  win: boolean;
  mult: number;
}

/** Ways (out of 216) to roll each total. */
export const SICBO_COUNTS: Readonly<Record<number, number>> = {
  3: 1, 4: 3, 5: 6, 6: 10, 7: 15, 8: 21, 9: 25, 10: 27, 11: 27, 12: 25, 13: 21, 14: 15, 15: 10, 16: 6, 17: 3, 18: 1,
};

export const SICBO_BIG_SMALL_PAY = 2.04;
export const SICBO_TRIPLE_PAY = 35.64;
/** Exact-total pays: 0.99 ÷ (ways / 216), 2 decimals. */
export const SICBO_TOTAL_PAY: Readonly<Record<number, number>> = {
  4: 71.28, 5: 35.64, 6: 21.38, 7: 14.26, 8: 10.18, 9: 8.55, 10: 7.92,
  11: 7.92, 12: 8.55, 13: 10.18, 14: 14.26, 15: 21.38, 16: 35.64, 17: 71.28,
};
export const SICBO_TOTALS: readonly number[] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

export function isTriple(d: readonly number[]): boolean {
  return d[0] === d[1] && d[1] === d[2];
}

export function sicboPay(bet: SicboBet): number {
  if (bet.kind === 'big' || bet.kind === 'small') return SICBO_BIG_SMALL_PAY;
  if (bet.kind === 'triple') return SICBO_TRIPLE_PAY;
  return SICBO_TOTAL_PAY[bet.total];
}

export function sicboWins(bet: SicboBet, d: readonly number[]): boolean {
  const sum = d[0] + d[1] + d[2];
  const triple = isTriple(d);
  switch (bet.kind) {
    case 'big': return !triple && sum >= 11 && sum <= 17;
    case 'small': return !triple && sum >= 4 && sum <= 10;
    case 'triple': return triple;
    case 'total': return sum === bet.total;
  }
}

/** Ways out of 216 that this bet wins. */
export function sicboWays(bet: SicboBet): number {
  if (bet.kind === 'big' || bet.kind === 'small') return 105;
  if (bet.kind === 'triple') return 6;
  return SICBO_COUNTS[bet.total];
}

export function sicboLabel(bet: SicboBet): string {
  switch (bet.kind) {
    case 'big': return '大';
    case 'small': return '小';
    case 'triple': return '圍骰';
    case 'total': return `總和 ${bet.total}`;
  }
}

export function sameSicboBet(a: SicboBet, b: SicboBet): boolean {
  return a.kind === b.kind && (a.kind !== 'total' || (b.kind === 'total' && a.total === b.total));
}

function parseParams(raw: unknown): SicboParams {
  if (!raw || typeof raw !== 'object') bad('請先選擇要押的位置。');
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case 'big':
    case 'small':
    case 'triple':
      return { kind: r.kind };
    case 'total':
      if (typeof r.total === 'number' && Number.isInteger(r.total) && r.total >= 4 && r.total <= 17) return { kind: 'total', total: r.total };
      return bad('總和要選 4 到 17。');
    default:
      return bad('請先選擇要押的位置。');
  }
}

export function settle(bet: SicboBet, dice: [number, number, number]): Step<SicboView, SicboView> {
  const sum = dice[0] + dice[1] + dice[2];
  const triple = isTriple(dice);
  const win = sicboWins(bet, dice);
  const mult = win ? sicboPay(bet) : 0;
  const view: SicboView = { bet, dice, sum, triple, win, mult };
  return {
    state: view,
    view,
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary: `${dice.join('・')} = ${sum} 點${triple ? '（圍骰）' : ''} · 押${sicboLabel(bet)}` },
  };
}

export const engine: GameEngine<SicboParams, SicboView, never, SicboView> = {
  id: 'sicbo',
  parseParams,
  start(rng: Rng, params: SicboParams) {
    const dice: [number, number, number] = [1 + rng.int(6), 1 + rng.int(6), 1 + rng.int(6)];
    return settle(params, dice);
  },
  maxPayoutMult: (params) => sicboPay(params),
};

export const rtpCases: RtpCase[] = [
  { label: '押大 2.04x', params: { kind: 'big' }, expected: (105 / 216) * 2.04 },
  { label: '押小 2.04x', params: { kind: 'small' }, expected: (105 / 216) * 2.04 },
  { label: '押圍骰 35.64x', params: { kind: 'triple' }, expected: (6 / 216) * 35.64 },
  { label: '押總和 4', params: { kind: 'total', total: 4 }, expected: (3 / 216) * 71.28 },
  { label: '押總和 7', params: { kind: 'total', total: 7 }, expected: (15 / 216) * 14.26 },
  { label: '押總和 10', params: { kind: 'total', total: 10 }, expected: (27 / 216) * 7.92 },
  { label: '押總和 14', params: { kind: 'total', total: 14 }, expected: (15 / 216) * 14.26 },
];
