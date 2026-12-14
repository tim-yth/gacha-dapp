// Tower (高塔攀爬): 9 floors, one trap per floor (decided at the start, one float each).
// Pick a tile per floor; collect any time after the first floor; topping floor 9 collects
// automatically; a trap loses everything. Two modes:
//
//   easy (簡單, default, legacy): 4 tiles per floor, 1 trap → safe chance 3/4 per floor.
//     Collect value after k floors = 0.99 × (4/3)^k rounded to the nearest cent (legacy
//     formula, kept bit-for-bit so old rounds replay unchanged). Exact RTP per stopping floor
//     = (3/4)^k × value: 99.00, 99.00, 99.14, 99.04, 98.96, 98.96, 99.05, 99.01, 99.04 (%) —
//     all < 100%; best stopping floor is 3 (99.140625%).
//   hard (困難): 2 tiles per floor, 1 trap → safe chance 1/2 per floor.
//     Collect value after k floors = 0.99 × 2^k = 99 × 2^k / 100, computed in whole cents and
//     rounded down (it is exact anyway): 1.98, 3.96, 7.92 … 506.88. Exact RTP for every
//     stopping floor = (1/2)^k × 0.99 × 2^k = 99.00% exactly. Kept at 9 floors like easy: the
//     top is 506.88x (a 10th floor would be 1013.76x), which stays well under ~1,000x.
//
// Params: undefined / {} (old rounds) = easy; { mode: 'hard' } = hard. The easy state and view
// carry no mode field, so old open rounds keep working; hard ones carry mode: 'hard'.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

export type TowerMode = 'easy' | 'hard';
export const TOWER_MODES: readonly TowerMode[] = ['easy', 'hard'];
export const TOWER_FLOORS = 9;
/** Tiles per floor in easy mode (the legacy layout). */
export const TOWER_COLUMNS = 4;
const COLUMNS: Record<TowerMode, number> = { easy: TOWER_COLUMNS, hard: 2 };

/** Tiles per floor for a mode (one of them is the trap). */
export function towerColumns(mode: TowerMode = 'easy'): number {
  return COLUMNS[mode];
}

export interface TowerParams {
  mode?: 'hard';
}
export interface TowerState {
  /** Trap column per floor (index 0 = floor 1). Hidden while active. */
  traps: number[];
  /** Column picked on each cleared floor. */
  picks: number[];
  /** Absent = easy (every round started before modes existed). */
  mode?: 'hard';
}
export interface TowerView {
  /** Floors cleared, 0–9. */
  floor: number;
  /** Column picked on each cleared floor. */
  picks: number[];
  /** Collect value now (1.00 before the first floor; not collectable at 0). */
  multiplier: number;
  /** Collect value after the next floor; null at the top. */
  next: number | null;
  /** Present only in hard mode (2 tiles per floor). */
  mode?: 'hard';
  /** Once over: the trap column on every floor, and the floor index that was hit (null if collected). */
  traps?: number[];
  hitFloor?: number | null;
}
export type TowerAction = { type: 'pick'; column: number } | { type: 'cashout' };

/** Collect value after `floors` cleared floors (1.00 at 0). */
export function towerMultiplier(floors: number, mode: TowerMode = 'easy'): number {
  if (floors <= 0) return 1;
  // Hard: 99 × 2^k cents is a whole number, so this floor is exact (never rounds up).
  if (mode === 'hard') return Math.floor(99 * Math.pow(2, floors)) / 100;
  return Math.round(0.99 * Math.pow(4 / 3, floors) * 100) / 100;
}

/** Chance of clearing `k` floors in a row. */
export function towerSurvival(k: number, mode: TowerMode = 'easy'): number {
  const n = COLUMNS[mode];
  return Math.pow((n - 1) / n, k);
}

const modeOf = (s: { mode?: 'hard' }): TowerMode => (s.mode === 'hard' ? 'hard' : 'easy');

function view(s: TowerState): TowerView {
  const k = s.picks.length;
  const m = modeOf(s);
  const v: TowerView = { floor: k, picks: s.picks.slice(), multiplier: towerMultiplier(k, m), next: k < TOWER_FLOORS ? towerMultiplier(k + 1, m) : null };
  if (s.mode === 'hard') v.mode = 'hard';
  return v;
}

function finish(s: TowerState, hitFloor: number | null): Step<TowerState, TowerView> {
  const k = s.picks.length;
  const mult = hitFloor === null ? towerMultiplier(k, modeOf(s)) : 0;
  const tag = s.mode === 'hard' ? '困難 · ' : '';
  let summary: string;
  if (hitFloor !== null) summary = `${tag}第 ${hitFloor + 1} 層踩到陷阱`;
  else if (k === TOWER_FLOORS) summary = `${tag}${TOWER_FLOORS} 層登頂 · ${mult.toFixed(2)}x`;
  else summary = `${tag}爬 ${k} 層收手 · ${mult.toFixed(2)}x`;
  return {
    state: s,
    view: { ...view(s), multiplier: mult, next: null, traps: s.traps.slice(), hitFloor },
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary },
  };
}

export const engine: GameEngine<TowerParams, TowerState, TowerAction, TowerView> = {
  id: 'tower',
  parseParams(raw) {
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== 'object' || Array.isArray(raw)) bad('參數格式不對。');
    const o = raw as Record<string, unknown>;
    for (const k of Object.keys(o)) if (k !== 'mode') bad('參數格式不對。');
    if (o.mode === undefined || o.mode === 'easy') return {};
    if (o.mode === 'hard') return { mode: 'hard' };
    bad('請選難度。');
  },
  parseAction(raw) {
    const a = raw as { type?: unknown; column?: unknown } | null;
    if (!a || typeof a !== 'object') bad('動作格式不對。');
    if (a.type === 'cashout') return { type: 'cashout' };
    if (a.type === 'pick') {
      const c = a.column;
      if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c >= TOWER_COLUMNS) bad('沒有這一格。');
      return { type: 'pick', column: c };
    }
    bad('不支援這個動作。');
  },
  start(rng, params) {
    const m = modeOf(params);
    const traps: number[] = [];
    for (let i = 0; i < TOWER_FLOORS; i++) traps.push(rng.int(COLUMNS[m]));
    const state: TowerState = m === 'hard' ? { traps, picks: [], mode: 'hard' } : { traps, picks: [] };
    return { state, view: view(state), stakeUnits: 1, done: false };
  },
  act(_rng, state, action) {
    if (action.type === 'cashout') {
      if (state.picks.length === 0) bad('先爬一層再領取。');
      return finish(state, null);
    }
    if (action.column >= COLUMNS[modeOf(state)]) bad('沒有這一格。');
    const floor = state.picks.length;
    if (state.traps[floor] === action.column) return finish(state, floor);
    const next: TowerState = { ...state, picks: [...state.picks, action.column] };
    if (next.picks.length === TOWER_FLOORS) return finish(next, null);
    return { state: next, view: view(next), stakeUnits: 1, done: false };
  },
  maxPayoutMult(params) {
    return towerMultiplier(TOWER_FLOORS, modeOf(params));
  },
};

/** RTP policy: always pick column 0, collect after `k` floors. */
function climbThenCollect(k: number) {
  return (v: TowerView) => (v.floor >= k ? { type: 'cashout' } : { type: 'pick', column: 0 });
}

/** Exact RTP of collecting after `k` floors. */
export const towerRtp = (k: number, mode: TowerMode = 'easy') => towerSurvival(k, mode) * towerMultiplier(k, mode);
const ev = towerRtp;

export const rtpCases: RtpCase[] = [
  { label: '簡單 · 爬 1 層收手', params: {}, policy: climbThenCollect(1), expected: ev(1) },
  { label: '簡單 · 爬 3 層收手（最高 RTP）', params: {}, policy: climbThenCollect(3), expected: ev(3), rounds: 600_000 },
  { label: '簡單 · 爬 2 層收手', params: {}, policy: climbThenCollect(2), expected: ev(2), rounds: 400_000 },
  { label: '困難 · 爬 1 層收手', params: { mode: 'hard' }, policy: climbThenCollect(1), expected: ev(1, 'hard'), rounds: 400_000 },
  { label: '困難 · 爬 2 層收手', params: { mode: 'hard' }, policy: climbThenCollect(2), expected: ev(2, 'hard'), rounds: 600_000 },
  { label: '困難 · 爬 3 層收手', params: { mode: 'hard' }, policy: climbThenCollect(3), expected: ev(3, 'hard'), rounds: 1_000_000 },
];
