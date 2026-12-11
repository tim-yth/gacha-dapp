// Limbo (林波): pick a target multiplier; a result multiplier is drawn and you win the target
// if the result reaches it.
// Result from one float u: 0.99 / u floored to the cent, shown within 1.00–1,000,000.00x.
// P(result ≥ t) = 0.99 / t for any target on the 0.01 grid (u has 32 bits, so at 1,000,000x the
// win chance is 4,253 / 2^32 = RTP 99.02%), so RTP is 99.00% for every target.
// 2026-12-12: target cap 20x → 1,000,000x and result cap 100x → 1,000,000x. Old rounds replay to the
// same win/loss and payout; only a result above 100x now shows its real value instead of 100.00x.
// The single-round payout cap (server/config.ts) still bounds what a high target can pay.
// Never raise the target cap past ~42,000,000x: from 0.99 × 2^32 / 100 ≈ 42.5M the 32-bit grain alone
// could push a target's RTP to 100% (docs/audit/A.md).
// Legacy rounded the result to the nearest cent instead, which let the win chance creep above
// 0.99 / t (RTP up to 99.49% at 1.01x); flooring restores the documented 0.99 / t.
// Slide and pump use the same draw with their own display caps (see resultFromFloat).
import type { GameEngine, RtpCase } from '../engine';
import { bad } from '../engine';

export const LIMBO_TARGET_MIN = 1.01;
export const LIMBO_TARGET_MAX = 1_000_000;
export const LIMBO_RESULT_MAX = 1_000_000;

export interface LimboParams {
  target: number;
}
export interface LimboView {
  target: number;
  /** Drawn multiplier, 1.00–1,000,000.00. */
  result: number;
  win: boolean;
}

/** Multiplier drawn from u in [0, 1): floor(0.99 / u) to the cent, clamped to 1.00–cap.
 *  For any t ≤ cap on the 0.01 grid, P(result ≥ t) = 0.99 / t. */
export function resultFromFloat(u: number, cap: number): number {
  const c = u > 0 ? Math.floor(99 / u) : Number.POSITIVE_INFINITY;
  return Math.min(Math.round(cap * 100), Math.max(100, c)) / 100;
}

/** Win chance for a target (0.99 / target). */
export function targetWinChance(target: number): number {
  return Math.min(1, 0.99 / target);
}

/** 1000000 → "1,000,000.00" */
const grouped = (m: number) => m.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Parse a target multiplier (2 decimals) within [min, max]; shared by limbo, slide and pump. */
export function parseTarget(raw: unknown, min: number, max: number): number {
  const t = (raw as { target?: unknown } | null)?.target;
  if (typeof t !== 'number' || !Number.isFinite(t)) bad('請設定目標倍率。');
  const target = Math.round(t * 100) / 100;
  if (target < min || target > max) bad(`目標倍率要在 ${grouped(min)}x 到 ${grouped(max)}x 之間。`);
  return target;
}

const fmt = (m: number) => grouped(m) + 'x';

export const engine: GameEngine<LimboParams, LimboView, never, LimboView> = {
  id: 'limbo',
  parseParams(raw) {
    return { target: parseTarget(raw, LIMBO_TARGET_MIN, LIMBO_TARGET_MAX) };
  },
  start(rng, { target }) {
    const result = resultFromFloat(rng.next(), LIMBO_RESULT_MAX);
    const win = result >= target;
    const view: LimboView = { target, result, win };
    return {
      state: view,
      view,
      stakeUnits: 1,
      done: true,
      outcome: { payoutMult: win ? target : 0, summary: `開出 ${fmt(result)} · ${win ? '達到' : '沒到'}目標 ${fmt(target)}` },
    };
  },
  maxPayoutMult({ target }) {
    return target;
  },
};

export const rtpCases: RtpCase[] = [
  { label: '目標 1.01x', params: { target: 1.01 }, expected: 0.99 },
  { label: '目標 2.00x', params: { target: 2 }, expected: 0.99 },
  { label: '目標 5.00x', params: { target: 5 }, expected: 0.99, rounds: 1_000_000 },
  { label: '目標 100.00x', params: { target: 100 }, expected: 0.99, rounds: 2_000_000 },
];
