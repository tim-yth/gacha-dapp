// Roulette — European single zero, one bet per spin (same as the legacy UI).
// Pays (stake included): red/black, odd/even, 1–18/19–36 → 2.00x · dozen → 3.00x ·
// straight number → 36.00x. Every bet returns 36/37 = 97.30% (house edge 2.70%).
// The pocket is rng.int(37); the wheel art and ball path are presentation only.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';
import type { Rng } from '../fair';

export type RouletteOutside = 'red' | 'black' | 'odd' | 'even' | 'low' | 'high';
export type RouletteBet =
  | { kind: RouletteOutside }
  | { kind: 'dozen'; dozen: 1 | 2 | 3 }
  | { kind: 'straight'; num: number };
/** Round params are the bet itself, e.g. { kind: 'red' }, { kind: 'dozen', dozen: 2 }, { kind: 'straight', num: 17 }. */
export type RouletteParams = RouletteBet;

export type PocketColor = 'red' | 'black' | 'green';

export interface RouletteView {
  bet: RouletteBet;
  /** Winning pocket 0–36. */
  number: number;
  color: PocketColor;
  win: boolean;
  /** payoutMult of the round (0 when lost). */
  mult: number;
}

export const RED_NUMBERS: readonly number[] = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const RED = new Set(RED_NUMBERS);

/** Pocket order on a European wheel, clockwise from 0. */
export const WHEEL_ORDER: readonly number[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

export const OUTSIDE_BETS: readonly RouletteOutside[] = ['red', 'black', 'odd', 'even', 'low', 'high'];

export function colorOf(n: number): PocketColor {
  if (n === 0) return 'green';
  return RED.has(n) ? 'red' : 'black';
}

/** Payout multiplier when the bet wins (stake included). */
export function betPay(bet: RouletteBet): number {
  if (bet.kind === 'straight') return 36;
  if (bet.kind === 'dozen') return 3;
  return 2;
}

export function betWins(bet: RouletteBet, n: number): boolean {
  switch (bet.kind) {
    case 'red': return RED.has(n);
    case 'black': return n !== 0 && !RED.has(n);
    case 'odd': return n % 2 === 1;
    case 'even': return n !== 0 && n % 2 === 0;
    case 'low': return n >= 1 && n <= 18;
    case 'high': return n >= 19 && n <= 36;
    case 'dozen': return n >= (bet.dozen - 1) * 12 + 1 && n <= bet.dozen * 12;
    case 'straight': return n === bet.num;
  }
}

/** Pockets this bet covers (for highlighting the board). */
export function betCovers(bet: RouletteBet): number[] {
  const out: number[] = [];
  for (let n = 0; n <= 36; n++) if (betWins(bet, n)) out.push(n);
  return out;
}

/** Chance to win, as a fraction. */
export function betChance(bet: RouletteBet): number {
  return betCovers(bet).length / 37;
}

/** Short zh-TW name of the bet, e.g. 紅色、第 2 打、單號 17. */
export function betLabel(bet: RouletteBet): string {
  switch (bet.kind) {
    case 'red': return '紅色';
    case 'black': return '黑色';
    case 'odd': return '單數';
    case 'even': return '雙數';
    case 'low': return '1–18';
    case 'high': return '19–36';
    case 'dozen': return `第 ${bet.dozen} 打`;
    case 'straight': return `單號 ${bet.num}`;
  }
}

export function pocketLabel(n: number): string {
  const c = colorOf(n);
  return `${c === 'green' ? '綠' : c === 'red' ? '紅' : '黑'} ${n}`;
}

export function sameBet(a: RouletteBet, b: RouletteBet): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'dozen' && b.kind === 'dozen') return a.dozen === b.dozen;
  if (a.kind === 'straight' && b.kind === 'straight') return a.num === b.num;
  return true;
}

function parseParams(raw: unknown): RouletteParams {
  if (!raw || typeof raw !== 'object') bad('請先選擇要押的位置。');
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case 'red':
    case 'black':
    case 'odd':
    case 'even':
    case 'low':
    case 'high':
      return { kind: r.kind };
    case 'dozen':
      if (r.dozen === 1 || r.dozen === 2 || r.dozen === 3) return { kind: 'dozen', dozen: r.dozen };
      return bad('請選第 1、2 或 3 打。');
    case 'straight':
      if (typeof r.num === 'number' && Number.isInteger(r.num) && r.num >= 0 && r.num <= 36) return { kind: 'straight', num: r.num };
      return bad('單號要選 0 到 36 之間的號碼。');
    default:
      return bad('請先選擇要押的位置。');
  }
}

/** Settle a spin that landed on pocket n (pure; used by start and by the tests). */
export function settle(bet: RouletteBet, n: number): Step<RouletteView, RouletteView> {
  const win = betWins(bet, n);
  const mult = win ? betPay(bet) : 0;
  const view: RouletteView = { bet, number: n, color: colorOf(n), win, mult };
  return {
    state: view,
    view,
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary: `開出${pocketLabel(n)} · 押${betLabel(bet)}` },
  };
}

export const engine: GameEngine<RouletteParams, RouletteView, never, RouletteView> = {
  id: 'roulette',
  parseParams,
  start(rng: Rng, params: RouletteParams) {
    return settle(params, rng.int(37));
  },
  maxPayoutMult: (params) => betPay(params),
};

const EV = 36 / 37;
export const rtpCases: RtpCase[] = [
  { label: '押紅色 2.00x', params: { kind: 'red' }, expected: EV },
  { label: '押黑色 2.00x', params: { kind: 'black' }, expected: EV },
  { label: '押單數 2.00x', params: { kind: 'odd' }, expected: EV },
  { label: '押雙數 2.00x', params: { kind: 'even' }, expected: EV },
  { label: '押 1–18 2.00x', params: { kind: 'low' }, expected: EV },
  { label: '押 19–36 2.00x', params: { kind: 'high' }, expected: EV },
  { label: '押第 2 打 3.00x', params: { kind: 'dozen', dozen: 2 }, expected: EV },
  { label: '押單號 0 36.00x', params: { kind: 'straight', num: 0 }, expected: EV },
  { label: '押單號 17 36.00x', params: { kind: 'straight', num: 17 }, expected: EV },
];
