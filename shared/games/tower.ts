// Tower (高塔攀爬): 9 floors × 4 tiles, one trap per floor (decided at the start, one float each).
// Pick a tile per floor; collect any time after the first floor; topping floor 9 collects
// automatically; a trap loses everything.
// Collect value after k floors = 0.99 × (4/3)^k rounded to the cent (legacy formula):
// survival (3/4)^k × value ≈ 0.99, RTP 98.96%–99.14% for every stopping floor.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

export const TOWER_FLOORS = 9;
export const TOWER_COLUMNS = 4;

export interface TowerState {
  /** Trap column per floor (index 0 = floor 1). Hidden while active. */
  traps: number[];
  /** Column picked on each cleared floor. */
  picks: number[];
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
  /** Once over: the trap column on every floor, and the floor index that was hit (null if collected). */
  traps?: number[];
  hitFloor?: number | null;
}
export type TowerAction = { type: 'pick'; column: number } | { type: 'cashout' };

/** Collect value after `floors` cleared floors (legacy formula; 1.00 at 0). */
export function towerMultiplier(floors: number): number {
  if (floors <= 0) return 1;
  return Math.round(0.99 * Math.pow(4 / 3, floors) * 100) / 100;
}

/** Chance of clearing `k` floors in a row. */
export function towerSurvival(k: number): number {
  return Math.pow(3 / 4, k);
}

function view(s: TowerState): TowerView {
  const k = s.picks.length;
  return { floor: k, picks: s.picks.slice(), multiplier: towerMultiplier(k), next: k < TOWER_FLOORS ? towerMultiplier(k + 1) : null };
}

function finish(s: TowerState, hitFloor: number | null): Step<TowerState, TowerView> {
  const k = s.picks.length;
  const mult = hitFloor === null ? towerMultiplier(k) : 0;
  let summary: string;
  if (hitFloor !== null) summary = `第 ${hitFloor + 1} 層踩到陷阱`;
  else if (k === TOWER_FLOORS) summary = `${TOWER_FLOORS} 層登頂 · ${mult.toFixed(2)}x`;
  else summary = `爬 ${k} 層收手 · ${mult.toFixed(2)}x`;
  return {
    state: s,
    view: { ...view(s), multiplier: mult, next: null, traps: s.traps.slice(), hitFloor },
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary },
  };
}

export const engine: GameEngine<Record<string, never>, TowerState, TowerAction, TowerView> = {
  id: 'tower',
  parseParams(raw) {
    if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) bad('參數格式不對。');
    return {};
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
  start(rng) {
    const traps: number[] = [];
    for (let i = 0; i < TOWER_FLOORS; i++) traps.push(rng.int(TOWER_COLUMNS));
    const state: TowerState = { traps, picks: [] };
    return { state, view: view(state), stakeUnits: 1, done: false };
  },
  act(_rng, state, action) {
    if (action.type === 'cashout') {
      if (state.picks.length === 0) bad('先爬一層再領取。');
      return finish(state, null);
    }
    const floor = state.picks.length;
    if (state.traps[floor] === action.column) return finish(state, floor);
    const next: TowerState = { ...state, picks: [...state.picks, action.column] };
    if (next.picks.length === TOWER_FLOORS) return finish(next, null);
    return { state: next, view: view(next), stakeUnits: 1, done: false };
  },
  maxPayoutMult() {
    return towerMultiplier(TOWER_FLOORS);
  },
};

/** RTP policy: always pick column 0, collect after `k` floors. */
function climbThenCollect(k: number) {
  return (v: TowerView) => (v.floor >= k ? { type: 'cashout' } : { type: 'pick', column: 0 });
}

const ev = (k: number) => towerSurvival(k) * towerMultiplier(k);

export const rtpCases: RtpCase[] = [
  { label: '爬 1 層收手', params: {}, policy: climbThenCollect(1), expected: ev(1) },
  { label: '爬 3 層收手（最高 RTP）', params: {}, policy: climbThenCollect(3), expected: ev(3), rounds: 600_000 },
  { label: '爬 2 層收手', params: {}, policy: climbThenCollect(2), expected: ev(2), rounds: 400_000 },
];
