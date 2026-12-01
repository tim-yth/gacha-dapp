// Keno — pick exactly 10 of 1–40 (as the legacy game), 10 numbers are drawn
// (shuffle of 1–40, first 10 in draw order). Pays by hits:
// 3 → 0.05x · 4 → 0.50x · 5 → 11x · 6 → 46x · 7 → 190x · 8 → 600x · 9 → 3000x · 10 → 10000x.
// Exact hypergeometric RTP 99.04%.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';
import type { Rng } from '../fair';
import { shuffle } from '../fair';

export const KENO_NUMBERS = 40;
export const KENO_PICKS = 10;
export const KENO_DRAWN = 10;
export const KENO_PAY: Readonly<Record<number, number>> = { 3: 0.05, 4: 0.5, 5: 11, 6: 46, 7: 190, 8: 600, 9: 3000, 10: 10000 };
export const KENO_MAX_MULT = 10000;

export interface KenoParams {
  /** 10 distinct numbers in 1–40, ascending. */
  picks: number[];
}

export interface KenoView {
  picks: number[];
  /** The 10 drawn numbers in draw order. */
  drawn: number[];
  /** Picked numbers that were drawn, in draw order. */
  hits: number[];
  mult: number;
}

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

/** Chance of exactly k hits (k = 0…10). */
export function kenoChance(k: number): number {
  return (comb(KENO_PICKS, k) * comb(KENO_NUMBERS - KENO_PICKS, KENO_DRAWN - k)) / comb(KENO_NUMBERS, KENO_DRAWN);
}

export function kenoPay(hits: number): number {
  return KENO_PAY[hits] ?? 0;
}

function parseParams(raw: unknown): KenoParams {
  const picks = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).picks : undefined;
  if (!Array.isArray(picks)) return bad('請選 10 個號碼。');
  for (const n of picks) {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > KENO_NUMBERS) return bad('號碼要在 1 到 40 之間。');
  }
  const uniq = [...new Set(picks as number[])].sort((a, b) => a - b);
  if (uniq.length !== picks.length) return bad('號碼不能重複。');
  if (uniq.length !== KENO_PICKS) return bad(`請選滿 10 個號碼（目前 ${uniq.length} 個）。`);
  return { picks: uniq };
}

export function settle(params: KenoParams, drawn: number[]): Step<KenoView, KenoView> {
  const chosen = new Set(params.picks);
  const hits = drawn.filter((n) => chosen.has(n));
  const mult = kenoPay(hits.length);
  const view: KenoView = { picks: params.picks, drawn, hits, mult };
  return {
    state: view,
    view,
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary: `中 ${hits.length} 個號碼` },
  };
}

export const engine: GameEngine<KenoParams, KenoView, never, KenoView> = {
  id: 'keno',
  parseParams,
  start(rng: Rng, params: KenoParams) {
    const all = Array.from({ length: KENO_NUMBERS }, (_, i) => i + 1);
    return settle(params, shuffle(rng, all).slice(0, KENO_DRAWN));
  },
  maxPayoutMult: () => KENO_MAX_MULT,
};

export const rtpCases: RtpCase[] = [
  { label: '選 1–10', params: { picks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, expected: 0.99042 },
  { label: '選 4、8…40', params: { picks: [4, 8, 12, 16, 20, 24, 28, 32, 36, 40] }, expected: 0.99042 },
];
