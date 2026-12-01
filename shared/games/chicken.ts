// Chicken (小雞過馬路): 8 lanes; each lane is safe with a chance set by the difficulty
// (easy 96% / medium 85% / hard 70% / extreme 50%). Each crossed lane multiplies the collect value
// by 0.99 ÷ safe chance (rounded to the cent), rounding after every lane exactly as legacy paid.
// Collect any time after the first lane; crossing all 8 collects automatically; a hit loses everything.
// Per-lane RTP 98.60%–99.00% (rounded step), compounding the longer you go.
// All 8 lanes are decided at the start (one float each) and stay hidden until the round is over.
// Legacy bug fixed: the lane ladder showed step^k while payouts compounded with rounding, so shown
// and paid values could differ (medium lane 3 showed 1.56x, paid 1.57x); both now use one table.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

export const CHICKEN_LANES = 8;

export type ChickenDifficulty = 'easy' | 'medium' | 'hard' | 'daredevil';

export const CHICKEN_DIFFICULTIES: { id: ChickenDifficulty; name: string; safe: number }[] = [
  { id: 'easy', name: '簡單', safe: 0.96 },
  { id: 'medium', name: '中等', safe: 0.85 },
  { id: 'hard', name: '困難', safe: 0.7 },
  { id: 'daredevil', name: '極限', safe: 0.5 },
];

const SAFE: Record<ChickenDifficulty, number> = { easy: 0.96, medium: 0.85, hard: 0.7, daredevil: 0.5 };
const r2 = (x: number) => Math.round(x * 100) / 100;

export interface ChickenParams {
  difficulty: ChickenDifficulty;
}
export interface ChickenState {
  difficulty: ChickenDifficulty;
  /** hits[i] = a car comes in lane i (0-based). Hidden while active. */
  hits: boolean[];
  /** Lanes crossed so far. */
  lane: number;
}
export interface ChickenView {
  difficulty: ChickenDifficulty;
  /** Lanes crossed so far, 0–8. */
  lane: number;
  /** Collect value now (1.00 before the first lane; not collectable at 0). */
  multiplier: number;
  /** Collect value after the next lane; null after the last lane. */
  next: number | null;
  /** Once over: which lanes had a car, and the lane that hit (null if collected). */
  hits?: boolean[];
  hitLane?: number | null;
}
export type ChickenAction = { type: 'cross' } | { type: 'cashout' };

/** Multiplier per lane step for a difficulty (0.99 ÷ safe chance, rounded to the cent). */
export function chickenStep(d: ChickenDifficulty): number {
  return r2(0.99 / SAFE[d]);
}

/** Collect value after 0…8 lanes (index = lanes crossed; index 0 = 1.00). */
export function chickenMultipliers(d: ChickenDifficulty): number[] {
  const step = chickenStep(d);
  const out = [1];
  for (let k = 1; k <= CHICKEN_LANES; k++) out.push(r2(out[k - 1] * step));
  return out;
}

/** Chance of crossing `k` lanes in a row. */
export function chickenSurvival(d: ChickenDifficulty, k: number): number {
  return Math.pow(SAFE[d], k);
}

function view(s: ChickenState): ChickenView {
  const table = chickenMultipliers(s.difficulty);
  return {
    difficulty: s.difficulty,
    lane: s.lane,
    multiplier: table[s.lane],
    next: s.lane < CHICKEN_LANES ? table[s.lane + 1] : null,
  };
}

function finish(s: ChickenState, hitLane: number | null): Step<ChickenState, ChickenView> {
  const mult = hitLane === null ? chickenMultipliers(s.difficulty)[s.lane] : 0;
  let summary: string;
  if (hitLane !== null) summary = `第 ${hitLane + 1} 條車道被撞`;
  else if (s.lane === CHICKEN_LANES) summary = `${CHICKEN_LANES} 條全過 · ${mult.toFixed(2)}x`;
  else summary = `過 ${s.lane} 條收手 · ${mult.toFixed(2)}x`;
  return {
    state: s,
    view: { ...view(s), multiplier: mult, next: null, hits: s.hits.slice(), hitLane },
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary },
  };
}

export const engine: GameEngine<ChickenParams, ChickenState, ChickenAction, ChickenView> = {
  id: 'chicken',
  parseParams(raw) {
    const d = (raw as { difficulty?: unknown } | null)?.difficulty;
    if (d !== 'easy' && d !== 'medium' && d !== 'hard' && d !== 'daredevil') bad('請選難度。');
    return { difficulty: d };
  },
  parseAction(raw) {
    const t = (raw as { type?: unknown } | null)?.type;
    if (t === 'cross') return { type: 'cross' };
    if (t === 'cashout') return { type: 'cashout' };
    bad('不支援這個動作。');
  },
  start(rng, { difficulty }) {
    const safe = SAFE[difficulty];
    const hits: boolean[] = [];
    for (let i = 0; i < CHICKEN_LANES; i++) hits.push(!(rng.next() < safe));
    const state: ChickenState = { difficulty, hits, lane: 0 };
    return { state, view: view(state), stakeUnits: 1, done: false };
  },
  act(_rng, state, action) {
    if (action.type === 'cashout') {
      if (state.lane === 0) bad('先過一條車道再領取。');
      return finish(state, null);
    }
    if (state.hits[state.lane]) return finish(state, state.lane);
    const next: ChickenState = { ...state, lane: state.lane + 1 };
    if (next.lane === CHICKEN_LANES) return finish(next, null);
    return { state: next, view: view(next), stakeUnits: 1, done: false };
  },
  maxPayoutMult({ difficulty }) {
    return chickenMultipliers(difficulty)[CHICKEN_LANES];
  },
};

/** RTP policy: cross `k` lanes, then collect. */
function crossThenCollect(k: number) {
  return (v: ChickenView) => (v.lane >= k ? { type: 'cashout' } : { type: 'cross' });
}

const ev = (d: ChickenDifficulty, k: number) => chickenSurvival(d, k) * chickenMultipliers(d)[k];

export const rtpCases: RtpCase[] = [
  { label: '簡單 · 過 1 條收手', params: { difficulty: 'easy' }, policy: crossThenCollect(1), expected: ev('easy', 1) },
  { label: '中等 · 過 3 條收手', params: { difficulty: 'medium' }, policy: crossThenCollect(3), expected: ev('medium', 3) },
  { label: '困難 · 過 2 條收手', params: { difficulty: 'hard' }, policy: crossThenCollect(2), expected: ev('hard', 2) },
  { label: '極限 · 過 1 條收手', params: { difficulty: 'daredevil' }, policy: crossThenCollect(1), expected: ev('daredevil', 1) },
  { label: '中等 · 8 條全過', params: { difficulty: 'medium' }, policy: crossThenCollect(8), expected: ev('medium', 8), rounds: 400_000 },
];
