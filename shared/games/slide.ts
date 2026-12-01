// Slide (滑軌開箱): pick a target (1.10–10.00x); a marker slides along a 1x–10x rail and you win
// the target if it stops at or beyond it. Same draw as limbo (0.99 / u floored to the cent),
// shown within 1.00–10.00x, so P(win) = 0.99 / target and RTP is 99.00% for every target.
// Legacy rounded to the nearest cent (RTP slightly above 99%); flooring fixes it (see limbo.ts).
import type { GameEngine, RtpCase } from '../engine';
import { parseTarget, resultFromFloat } from './limbo';

export const SLIDE_TARGET_MIN = 1.1;
export const SLIDE_TARGET_MAX = 10;
/** The rail runs from 1x to this value. */
export const SLIDE_RESULT_MAX = 10;

export interface SlideParams {
  target: number;
}
export interface SlideView {
  target: number;
  /** Where the marker stopped, 1.00–10.00. */
  result: number;
  win: boolean;
}

/** Position of a multiplier on the rail, 0–1 (log scale: 1x at 0, 10x at 1). */
export function slideRailPosition(mult: number): number {
  return Math.min(1, Math.max(0, Math.log10(Math.max(1, mult)) / Math.log10(SLIDE_RESULT_MAX)));
}

const fmt = (m: number) => m.toFixed(2) + 'x';

export const engine: GameEngine<SlideParams, SlideView, never, SlideView> = {
  id: 'slide',
  parseParams(raw) {
    return { target: parseTarget(raw, SLIDE_TARGET_MIN, SLIDE_TARGET_MAX) };
  },
  start(rng, { target }) {
    const result = resultFromFloat(rng.next(), SLIDE_RESULT_MAX);
    const win = result >= target;
    const view: SlideView = { target, result, win };
    return {
      state: view,
      view,
      stakeUnits: 1,
      done: true,
      outcome: { payoutMult: win ? target : 0, summary: `停在 ${fmt(result)} · ${win ? '達到' : '沒到'}目標 ${fmt(target)}` },
    };
  },
  maxPayoutMult({ target }) {
    return target;
  },
};

export const rtpCases: RtpCase[] = [
  { label: '目標 1.10x', params: { target: 1.1 }, expected: 0.99 },
  { label: '目標 2.00x', params: { target: 2 }, expected: 0.99 },
  { label: '目標 10.00x', params: { target: 10 }, expected: 0.99, rounds: 2_000_000 },
];
