// Rock paper scissors streak — multi-step. Each throw the opponent picks one of
// three hands with equal chance (rng.int(3), drawn after the player commits).
// Tie → throw again (nothing changes); win → multiplier × 1.98 (rounded to 2
// decimals each step); loss → the round ends at 0. After at least one win the
// player may take the current multiplier (領取). The 10th win ends the round.
//
// Legacy bug fixed: the legacy paid × 2.97 per win, computed as 0.99 ÷ (1/3). With
// ties replayed, a decided throw is a win half of the time, so × 2.97 returned
// 148.5% per step. × 1.98 = 0.99 ÷ (1/2) restores 99.00% per step; taking the
// prize after k wins returns ladder[k] / 2^k ≤ 0.99^k.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad, EngineError, r2 } from '../engine';
import type { Rng } from '../fair';

export type Hand = 'rock' | 'paper' | 'scissors';
export const HANDS: readonly Hand[] = ['rock', 'paper', 'scissors'];
export const HAND_NAMES: Readonly<Record<Hand, string>> = { rock: '石頭', paper: '布', scissors: '剪刀' };
/** What each hand beats. */
export const BEATS: Readonly<Record<Hand, Hand>> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

export const RPS_STEP = 1.98;
export const RPS_MAX_WINS = 10;
/** Multiplier after k wins (k = 0…10): 1, 1.98, 3.92, 7.76, 15.36, … */
export const RPS_LADDER: readonly number[] = (() => {
  const out = [1];
  for (let k = 1; k <= RPS_MAX_WINS; k++) out.push(r2(out[k - 1] * RPS_STEP));
  return out;
})();
/** Throws kept in the round history (older ones are dropped). */
const HISTORY = 24;

export type RpsResult = 'win' | 'tie' | 'loss';
export interface RpsThrow {
  you: Hand;
  opp: Hand;
  result: RpsResult;
}

export interface RpsState {
  wins: number;
  /** Current multiplier = RPS_LADDER[wins] while active; payoutMult once done. */
  mult: number;
  /** Total throws so far (ties included). */
  throwsCount: number;
  /** Most recent throws, oldest first (at most 24). */
  throws: RpsThrow[];
  status: 'active' | 'lost' | 'cashed' | 'maxed';
}

/** Same as the state: nothing hidden (the opponent's hand is drawn only after each throw). */
export interface RpsView extends RpsState {
  /** Multiplier after one more win, null at the cap. */
  next: number | null;
}

export type RpsAction = { type: 'throw'; hand: Hand } | { type: 'cashout' };

export function judge(you: Hand, opp: Hand): RpsResult {
  if (you === opp) return 'tie';
  return BEATS[you] === opp ? 'win' : 'loss';
}

function viewOf(s: RpsState): RpsView {
  return { ...s, throws: s.throws.slice(), next: s.wins < RPS_MAX_WINS && s.status === 'active' ? RPS_LADDER[s.wins + 1] : null };
}

function step(s: RpsState): Step<RpsState, RpsView> {
  const done = s.status !== 'active';
  const out: Step<RpsState, RpsView> = { state: s, view: viewOf(s), stakeUnits: 1, done };
  if (done) {
    const summary =
      s.status === 'lost' ? (s.wins ? `連勝 ${s.wins} 局後輸` : '第一局就輸')
      : s.status === 'maxed' ? `連勝 ${s.wins} 局（最高）`
      : `連勝 ${s.wins} 局領取`;
    out.outcome = { payoutMult: s.mult, summary };
  }
  return out;
}

function parseAction(raw: unknown): RpsAction {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (r.type === 'cashout') return { type: 'cashout' };
  if (r.type === 'throw' && typeof r.hand === 'string' && (HANDS as readonly string[]).includes(r.hand)) return { type: 'throw', hand: r.hand as Hand };
  return bad('請出石頭、剪刀或布。');
}

export const engine: GameEngine<Record<string, never>, RpsState, RpsAction, RpsView> = {
  id: 'rps',
  parseParams: () => ({}),
  parseAction,
  start() {
    return step({ wins: 0, mult: 1, throwsCount: 0, throws: [], status: 'active' });
  },
  act(rng: Rng, state: RpsState, action: RpsAction) {
    if (state.status !== 'active') throw new EngineError('ROUND_OVER', '這一局已經結束。');
    if (action.type === 'cashout') {
      if (state.wins === 0) bad('先贏一局才能領取。');
      return step({ ...state, throws: state.throws.slice(), status: 'cashed' });
    }
    const opp = HANDS[rng.int(3)];
    const result = judge(action.hand, opp);
    const throws = [...state.throws, { you: action.hand, opp, result }].slice(-HISTORY);
    const base = { ...state, throws, throwsCount: state.throwsCount + 1 };
    if (result === 'tie') return step(base);
    if (result === 'loss') return step({ ...base, mult: 0, status: 'lost' });
    const wins = state.wins + 1;
    return step({ ...base, wins, mult: RPS_LADDER[wins], status: wins >= RPS_MAX_WINS ? 'maxed' : 'active' });
  },
  maxPayoutMult: () => RPS_LADDER[RPS_MAX_WINS],
};

/** Policy for the RTP check: throw until `target` wins, then take the prize. */
function takeAfter(target: number) {
  return (view: RpsView) => (view.wins >= target ? { type: 'cashout' } : { type: 'throw', hand: 'rock' });
}

export const rtpCases: RtpCase[] = [
  { label: '贏 1 局就領取', params: {}, policy: takeAfter(1), expected: RPS_LADDER[1] / 2 },
  { label: '贏 3 局領取', params: {}, policy: takeAfter(3), expected: RPS_LADDER[3] / 8 },
  { label: '一路到 10 連勝', params: {}, policy: takeAfter(RPS_MAX_WINS), expected: RPS_LADDER[RPS_MAX_WINS] / 1024 },
];
