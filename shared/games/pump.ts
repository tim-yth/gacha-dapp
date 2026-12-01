// Pump (氣球開箱): pick a target (1.10–10.00x); the balloon inflates from 1.00x and you win the
// target if it reaches it before bursting. Burst point = limbo's draw (0.99 / u floored to the
// cent) shown within 1.00–20.00x (legacy cap), so P(win) = 0.99 / target, RTP 99.00% for every target.
// Legacy rounded to the nearest cent (RTP slightly above 99%); flooring fixes it (see limbo.ts).
import type { GameEngine, RtpCase } from '../engine';
import { parseTarget, resultFromFloat } from './limbo';

export const PUMP_TARGET_MIN = 1.1;
export const PUMP_TARGET_MAX = 10;
export const PUMP_BURST_MAX = 20;

export interface PumpParams {
  target: number;
}
export interface PumpView {
  target: number;
  /** Where this balloon bursts, 1.00–20.00 (on a win it is at or above the target). */
  burst: number;
  win: boolean;
}

const fmt = (m: number) => m.toFixed(2) + 'x';

export const engine: GameEngine<PumpParams, PumpView, never, PumpView> = {
  id: 'pump',
  parseParams(raw) {
    return { target: parseTarget(raw, PUMP_TARGET_MIN, PUMP_TARGET_MAX) };
  },
  start(rng, { target }) {
    const burst = resultFromFloat(rng.next(), PUMP_BURST_MAX);
    const win = burst >= target;
    const view: PumpView = { target, burst, win };
    return {
      state: view,
      view,
      stakeUnits: 1,
      done: true,
      outcome: { payoutMult: win ? target : 0, summary: win ? `撐到 ${fmt(target)} 沒爆` : `在 ${fmt(burst)} 爆了 · 目標 ${fmt(target)}` },
    };
  },
  maxPayoutMult({ target }) {
    return target;
  },
};

export const rtpCases: RtpCase[] = [
  { label: '目標 1.10x', params: { target: 1.1 }, expected: 0.99 },
  { label: '目標 2.00x', params: { target: 2 }, expected: 0.99 },
  { label: '目標 3.00x', params: { target: 3 }, expected: 0.99, rounds: 500_000 },
];
