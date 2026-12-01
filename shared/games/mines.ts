// Mines (尋寶挖礦): 5×5 board with 3, 5 or 10 mines placed at the start (shuffle of the 25 spots).
// Open tiles one by one; collect any time after the first safe tile; a mine loses everything.
// Collect multiplier after k safe tiles = 0.99 ÷ P(k safe in a row), exact combinatorics, rounded
// to the cent, capped at 10.00x (legacy formula kept as is). RTP ≤ 99.44%, lower once the cap bites.
// Opening every safe tile collects automatically (legacy left the round stuck waiting for a tap).
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';
import { shuffle } from '../fair';

export const MINES_TILES = 25;
export const MINES_COLUMNS = 5;
export const MINES_OPTIONS = [3, 5, 10] as const;
export const MINES_CAP = 10;

export type MinesCount = (typeof MINES_OPTIONS)[number];

export interface MinesParams {
  mines: MinesCount;
}
export interface MinesState {
  mines: MinesCount;
  /** Mine positions 0–24, ascending. Hidden while active. */
  spots: number[];
  /** Safe tiles opened, in order. */
  revealed: number[];
}
export interface MinesView {
  mines: MinesCount;
  /** Safe tiles opened, in order. */
  revealed: number[];
  /** Collect value now (1.00 before the first tile; not collectable at 0 tiles). */
  multiplier: number;
  /** Collect value after one more safe tile; null when no safe tile is left. */
  next: number | null;
  /** Once over: all mine positions, and the mine that was hit (null if collected). */
  spots?: number[];
  hit?: number | null;
}
export type MinesAction = { type: 'reveal'; index: number } | { type: 'cashout' };

/** Collect multiplier after `cleared` safe tiles with `mines` mines (legacy formula, bit-for-bit). */
export function minesMultiplier(mines: number, cleared: number): number {
  if (cleared <= 0) return 1;
  const comb = (n: number, k: number): number => {
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
    return r;
  };
  const p = comb(MINES_TILES - mines, cleared) / comb(MINES_TILES, cleared);
  return Math.min(MINES_CAP, Math.round((0.99 / p) * 100) / 100);
}

/** Chance that the next `k` tiles opened from a fresh board are all safe. */
export function minesSurvival(mines: number, k: number): number {
  let p = 1;
  for (let i = 0; i < k; i++) p *= (MINES_TILES - mines - i) / (MINES_TILES - i);
  return p;
}

function activeView(s: MinesState): MinesView {
  const k = s.revealed.length;
  return {
    mines: s.mines,
    revealed: s.revealed.slice(),
    multiplier: minesMultiplier(s.mines, k),
    next: k < MINES_TILES - s.mines ? minesMultiplier(s.mines, k + 1) : null,
  };
}

function finish(s: MinesState, hit: number | null): Step<MinesState, MinesView> {
  const k = s.revealed.length;
  const mult = hit === null ? minesMultiplier(s.mines, k) : 0;
  return {
    state: s,
    view: { ...activeView(s), multiplier: mult, next: null, spots: s.spots.slice(), hit },
    stakeUnits: 1,
    done: true,
    outcome: {
      payoutMult: mult,
      summary: hit === null ? `挖開 ${k} 格收手 · ${mult.toFixed(2)}x` : `挖到地雷 · 已挖開 ${k} 格`,
    },
  };
}

export const engine: GameEngine<MinesParams, MinesState, MinesAction, MinesView> = {
  id: 'mines',
  parseParams(raw) {
    const m = (raw as { mines?: unknown } | null)?.mines;
    if (m !== 3 && m !== 5 && m !== 10) bad('地雷數只能選 3、5 或 10 顆。');
    return { mines: m };
  },
  parseAction(raw) {
    const a = raw as { type?: unknown; index?: unknown } | null;
    if (!a || typeof a !== 'object') bad('動作格式不對。');
    if (a.type === 'cashout') return { type: 'cashout' };
    if (a.type === 'reveal') {
      const i = a.index;
      if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= MINES_TILES) bad('沒有這一格。');
      return { type: 'reveal', index: i };
    }
    bad('不支援這個動作。');
  },
  start(rng, { mines }) {
    const order = shuffle(rng, Array.from({ length: MINES_TILES }, (_, i) => i));
    const state: MinesState = { mines, spots: order.slice(0, mines).sort((a, b) => a - b), revealed: [] };
    return { state, view: activeView(state), stakeUnits: 1, done: false };
  },
  act(_rng, state, action) {
    if (action.type === 'cashout') {
      if (state.revealed.length === 0) bad('先挖開一格再收手。');
      return finish(state, null);
    }
    const i = action.index;
    if (state.revealed.includes(i)) bad('這一格已經挖開了。');
    if (state.spots.includes(i)) return finish(state, i);
    const next: MinesState = { ...state, revealed: [...state.revealed, i] };
    if (next.revealed.length === MINES_TILES - state.mines) return finish(next, null);
    return { state: next, view: activeView(next), stakeUnits: 1, done: false };
  },
  maxPayoutMult() {
    return MINES_CAP;
  },
};

/** RTP policy: open the lowest unopened tile until `k` are open, then collect. */
function openThenCollect(k: number) {
  return (view: MinesView) => {
    if (view.revealed.length >= k) return { type: 'cashout' };
    let i = 0;
    while (view.revealed.includes(i)) i++;
    return { type: 'reveal', index: i };
  };
}

export const rtpCases: RtpCase[] = [
  { label: '3 顆雷 · 挖 1 格收手（最高 RTP）', params: { mines: 3 }, policy: openThenCollect(1), expected: minesSurvival(3, 1) * minesMultiplier(3, 1) },
  { label: '3 顆雷 · 挖 5 格收手', params: { mines: 3 }, policy: openThenCollect(5), expected: minesSurvival(3, 5) * minesMultiplier(3, 5), rounds: 400_000 },
  { label: '5 顆雷 · 挖 3 格收手', params: { mines: 5 }, policy: openThenCollect(3), expected: minesSurvival(5, 3) * minesMultiplier(5, 3), rounds: 400_000 },
  { label: '10 顆雷 · 挖 2 格收手', params: { mines: 10 }, policy: openThenCollect(2), expected: minesSurvival(10, 2) * minesMultiplier(10, 2), rounds: 400_000 },
];
