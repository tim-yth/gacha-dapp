// Crash (火箭開箱): the multiplier climbs along a fixed curve; collect before the rocket blows up.
//
// Crash point — one float u per round:
//   c = 0.99 / u, rounded UP to the cent and kept within 1.00–20.00.
//   For every x on the 0.01 grid below 20.00: P(crash point > x) = P(c > x) = 0.99 / x,
//   so collecting at any x returns exactly 0.99x on average (RTP 99.00%, independent of timing).
//   u ≥ 0.99 (1% of rounds) gives 1.00: the rocket blows up at lift-off (legacy rounded to the
//   nearest cent and could produce 0.99; nothing below 1.00 exists here).
//   20.00 is the cap (as legacy): the rocket never flies past it, so the highest collectable
//   multiplier is 19.99x and auto-collect targets go up to 19.99x.
//
// Timing (server and app share it): mult(ms) = e^(K·ms) floored to the cent —
//   1.50x at 2.7 s, 2.00x at 4.6 s, 5.00x at 10.7 s, 10.00x at 15.4 s, 20.00x at 20.0 s.
//   Constant risk per second: after lift-off the rocket survives each second with the same odds.
//   (Legacy ticked ×1.05 every 100 ms and reached 2x in 1.3 s, too fast to react to.)
//
// Settlement (the engine only compares numbers; the server owns the clock):
//   { type: 'cashout', at } → at is the multiplier on the curve when the request arrived
//     (crashMultAt(elapsed)); wins `at` iff at < crash point. With an auto-collect target the
//     earlier event counts, so at is capped to the target.
//   { type: 'end' } → called by the server at crashEndMs(state): wins `target` iff target < crash point.
import type { Rng } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** The rocket never flies past this multiplier. */
export const CRASH_MAX = 20;
/** Auto-collect target range. */
export const CRASH_TARGET_MIN = 1.01;
export const CRASH_TARGET_MAX = 19.99;
/** Curve growth per millisecond: mult(ms) = e^(CRASH_K·ms). */
export const CRASH_K = 0.00015;

export interface CrashParams {
  /** Auto-collect at this multiplier; null = collect by hand. */
  target: number | null;
}

/** Server-side state. The server reads it to time the round (see crashEndMs). */
export interface CrashState {
  crashPoint: number;
  target: number | null;
}

export interface CrashView {
  target: number | null;
  /** Revealed once the round is over. */
  crashPoint?: number;
  /** Once over: the multiplier collected (by hand or automatically), or null if the rocket blew up first. */
  cashedOutAt?: number | null;
}

export type CrashAction = { type: 'cashout'; at: number } | { type: 'end' };

const cents = (x: number) => Math.round(x * 100) / 100;

/** Multiplier on the curve `ms` milliseconds after lift-off (floored to the cent, 1.00–20.00). */
export function crashMultAt(ms: number): number {
  if (!(ms > 0)) return 1;
  const m = Math.floor(Math.exp(CRASH_K * ms) * 100 + 1e-7) / 100;
  return m < CRASH_MAX ? m : CRASH_MAX;
}

/** First whole millisecond at which the curve reaches `mult` (0 for ≤ 1.00, Infinity above the cap). */
export function crashMsFor(mult: number): number {
  if (!(mult > 1)) return 0;
  if (mult > CRASH_MAX) return Number.POSITIVE_INFINITY;
  let ms = Math.max(0, Math.ceil(Math.log(mult) / CRASH_K) - 2);
  while (crashMultAt(ms) < mult) ms++;
  while (ms > 0 && crashMultAt(ms - 1) >= mult) ms--;
  return ms;
}

/** Crash point for the round's float u in [0, 1). */
export function crashPointFromFloat(u: number): number {
  const c = u > 0 ? Math.ceil(99 / u) : Number.POSITIVE_INFINITY;
  return Math.min(CRASH_MAX * 100, Math.max(100, c)) / 100;
}

/** Chance that collecting at `x` succeeds (P(crash point > x)). */
export function crashWinChance(x: number): number {
  if (x >= CRASH_MAX) return 0;
  return Math.min(1, 0.99 / x);
}

/** Server helper: ms after lift-off at which to send { type: 'end' } (auto-collect time or crash time).
 *  Never expose it to the player while the round is active — it reveals the crash point. */
export function crashEndMs(state: CrashState): number {
  const t = state.target;
  return crashMsFor(t !== null && t < state.crashPoint ? t : state.crashPoint);
}

const fmt = (m: number) => m.toFixed(2) + 'x';

function settle(state: CrashState, at: number | null, auto: boolean): Step<CrashState, CrashView> {
  const won = at !== null && at < state.crashPoint;
  const cp = state.crashPoint;
  let summary: string;
  if (won) summary = `${auto ? '自動領取' : '領取'} ${fmt(at)} · 爆點 ${fmt(cp)}`;
  else if (cp <= 1) summary = '起飛就爆了 · 爆點 1.00x';
  else summary = `爆點 ${fmt(cp)} · 沒領到`;
  return {
    state,
    view: { target: state.target, crashPoint: cp, cashedOutAt: won ? at : null },
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: won ? at! : 0, summary },
  };
}

export const engine: GameEngine<CrashParams, CrashState, CrashAction, CrashView> = {
  id: 'crash',
  parseParams(raw) {
    if (raw === undefined || raw === null) return { target: null };
    if (typeof raw !== 'object' || Array.isArray(raw)) bad('參數格式不對。');
    const t = (raw as { target?: unknown }).target;
    if (t === undefined || t === null) return { target: null };
    if (typeof t !== 'number' || !Number.isFinite(t)) bad('自動領取倍率要是數字。');
    const target = cents(t);
    if (target < CRASH_TARGET_MIN || target > CRASH_TARGET_MAX) bad(`自動領取倍率要在 ${fmt(CRASH_TARGET_MIN)} 到 ${fmt(CRASH_TARGET_MAX)} 之間。`);
    return { target };
  },
  parseAction(raw) {
    const a = raw as { type?: unknown; at?: unknown } | null;
    if (!a || typeof a !== 'object') bad('動作格式不對。');
    if (a.type === 'end') return { type: 'end' };
    if (a.type === 'cashout') {
      if (typeof a.at !== 'number' || !Number.isFinite(a.at)) bad('領取倍率要是數字。');
      const at = cents(a.at);
      if (at < 1 || at > CRASH_MAX) bad('領取倍率不在範圍內。');
      return { type: 'cashout', at };
    }
    bad('不支援這個動作。');
  },
  start(rng: Rng, params) {
    const state: CrashState = { crashPoint: crashPointFromFloat(rng.next()), target: params.target };
    return { state, view: { target: params.target }, stakeUnits: 1, done: false };
  },
  act(_rng, state, action) {
    if (action.type === 'end') return settle(state, state.target, true);
    const t = state.target;
    if (t !== null && action.at >= t) return settle(state, t, true);
    return settle(state, action.at, false);
  },
  maxPayoutMult(params) {
    return params.target ?? CRASH_MAX;
  },
};

const end = () => ({ type: 'end' });

export const rtpCases: RtpCase[] = [
  { label: '自動領取 1.01x', params: { target: 1.01 }, policy: end, expected: 0.99 },
  { label: '自動領取 2.00x', params: { target: 2 }, policy: end, expected: 0.99 },
  { label: '自動領取 5.00x', params: { target: 5 }, policy: end, expected: 0.99, rounds: 1_000_000 },
  { label: '手動 1.50x 領取', params: {}, policy: () => ({ type: 'cashout', at: 1.5 }), expected: 0.99 },
];
