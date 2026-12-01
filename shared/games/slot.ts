// Slot — 5 reels × 3 rows, 10 fixed lines, same math as the legacy game.
// Every cell is drawn independently with the symbol weights below (reel by reel,
// top row first). A line pays when 3, 4 or 5 identical symbols run from the
// leftmost reel; each line pays its own multiple of the bet and line wins add up.
// Paytable = original table × 1.2059. Exact RTP 98.94% (10 × per-line EV, see tests).
import type { GameEngine, RtpCase, Step } from '../engine';
import { r2 } from '../engine';
import type { Rng } from '../fair';
import { pickWeighted } from '../fair';

export const SLOT_REELS = 5;
export const SLOT_ROWS = 3;

export const SLOT_SYMBOLS = [
  { key: 'cherry', name: '櫻桃' },
  { key: 'lemon', name: '檸檬' },
  { key: 'orange', name: '橘子' },
  { key: 'bell', name: '鈴鐺' },
  { key: 'star', name: '星星' },
  { key: 'seven', name: '七' },
  { key: 'diamond', name: '鑽石' },
] as const;
export type SlotSymbolKey = (typeof SLOT_SYMBOLS)[number]['key'];

/** Chance of each symbol per cell, in percent (sums to 100). */
export const SLOT_WEIGHTS: readonly number[] = [30, 25, 18, 12, 8, 5, 2];

/** Line pay for 3 / 4 / 5 in a row, per symbol. */
export const SLOT_PAY: readonly (readonly [number, number, number])[] = [
  [0.6, 2.41, 8.44],
  [0.6, 2.41, 8.44],
  [1.81, 4.82, 18.09],
  [3.62, 9.65, 36.18],
  [6.03, 18.09, 84.41],
  [18.09, 48.24, 192.94],
  [48.24, 192.94, 844.13],
];

/** Row index on each reel for the 10 lines. */
export const SLOT_LINES: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0],
  [1, 1, 1, 1, 1],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0],
  [2, 2, 1, 2, 2],
  [1, 0, 1, 2, 1],
  [1, 2, 1, 0, 1],
  [0, 1, 1, 1, 0],
];

export interface SlotLineWin {
  /** Index into SLOT_LINES. */
  line: number;
  symbol: number;
  /** 3, 4 or 5 matching symbols from the left. */
  count: number;
  pay: number;
}

export interface SlotView {
  /** grid[reel][row], symbol indexes into SLOT_SYMBOLS. */
  grid: number[][];
  wins: SlotLineWin[];
  /** Sum of line pays = payoutMult. */
  mult: number;
}

/** Pay of one line given its 5 symbols (left to right); null when it does not pay. */
export function lineWin(seq: readonly number[]): { symbol: number; count: number; pay: number } | null {
  let count = 1;
  for (let i = 1; i < seq.length; i++) {
    if (seq[i] === seq[0]) count++;
    else break;
  }
  if (count < 3) return null;
  return { symbol: seq[0], count, pay: SLOT_PAY[seq[0]][count - 3] };
}

export function evaluateGrid(grid: readonly (readonly number[])[]): { wins: SlotLineWin[]; mult: number } {
  const wins: SlotLineWin[] = [];
  let cents = 0;
  SLOT_LINES.forEach((rows, line) => {
    const w = lineWin(rows.map((row, reel) => grid[reel][row]));
    if (!w) return;
    wins.push({ line, ...w });
    cents += Math.round(w.pay * 100);
  });
  return { wins, mult: cents / 100 };
}

/** Highest possible total: every cell a diamond. */
export const SLOT_MAX_MULT = r2(SLOT_LINES.length * SLOT_PAY[6][2]);

function summaryOf(wins: SlotLineWin[], mult: number): string {
  if (!wins.length) return '沒有連線';
  const best = wins.reduce((a, b) => (b.pay > a.pay ? b : a));
  return `${wins.length} 條線 · 最大 ${SLOT_SYMBOLS[best.symbol].name} ${best.count} 連 · 合計 ${mult.toFixed(2)}x`;
}

export function settle(grid: number[][]): Step<SlotView, SlotView> {
  const { wins, mult } = evaluateGrid(grid);
  const view: SlotView = { grid, wins, mult };
  return { state: view, view, stakeUnits: 1, done: true, outcome: { payoutMult: mult, summary: summaryOf(wins, mult) } };
}

export const engine: GameEngine<Record<string, never>, SlotView, never, SlotView> = {
  id: 'slot',
  parseParams: () => ({}),
  start(rng: Rng) {
    const grid: number[][] = [];
    for (let reel = 0; reel < SLOT_REELS; reel++) {
      const col: number[] = [];
      for (let row = 0; row < SLOT_ROWS; row++) col.push(pickWeighted(rng, SLOT_WEIGHTS));
      grid.push(col);
    }
    return settle(grid);
  },
  maxPayoutMult: () => SLOT_MAX_MULT,
};

export const rtpCases: RtpCase[] = [{ label: '10 條線', params: {}, expected: 0.98942 }];
