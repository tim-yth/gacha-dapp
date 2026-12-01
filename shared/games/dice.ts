// Dice (骰子寶箱): pick a win chance (10–90%), roll 0–99, win if the roll is below the chance.
// Payout = 0.99 ÷ chance, rounded to the cent exactly as legacy (so 40% pays 2.47x, not 2.48x).
// RTP = chance × payout: 98.60%–99.44% depending on the chance (rounding), never above 1.
import type { GameEngine, RtpCase } from '../engine';
import { bad } from '../engine';

export const DICE_CHANCE_MIN = 10;
export const DICE_CHANCE_MAX = 90;

export interface DiceParams {
  /** Win chance in percent, whole number 10–90. */
  chance: number;
}
export interface DiceView {
  chance: number;
  /** 0–99. */
  roll: number;
  win: boolean;
  /** Payout multiplier for this chance (paid only on a win). */
  multiplier: number;
}

/** Payout multiplier for a win chance in percent (legacy formula, kept bit-for-bit). */
export function diceMultiplier(chance: number): number {
  return Math.round((0.99 / (chance / 100)) * 100) / 100;
}

/** Exact return to player for a chance. */
export function diceRtp(chance: number): number {
  return (chance / 100) * diceMultiplier(chance);
}

export const engine: GameEngine<DiceParams, DiceView, never, DiceView> = {
  id: 'dice',
  parseParams(raw) {
    const c = (raw as { chance?: unknown } | null)?.chance;
    if (typeof c !== 'number' || !Number.isInteger(c) || c < DICE_CHANCE_MIN || c > DICE_CHANCE_MAX) {
      bad(`勝率要是 ${DICE_CHANCE_MIN}% 到 ${DICE_CHANCE_MAX}% 之間的整數。`);
    }
    return { chance: c };
  },
  start(rng, { chance }) {
    const roll = rng.int(100);
    const win = roll < chance;
    const multiplier = diceMultiplier(chance);
    const view: DiceView = { chance, roll, win, multiplier };
    return {
      state: view,
      view,
      stakeUnits: 1,
      done: true,
      outcome: { payoutMult: win ? multiplier : 0, summary: win ? `擲出 ${roll} · 小於 ${chance} 達標` : `擲出 ${roll} · 沒有小於 ${chance}` },
    };
  },
  maxPayoutMult({ chance }) {
    return diceMultiplier(chance);
  },
};

export const rtpCases: RtpCase[] = [
  { label: '勝率 50%', params: { chance: 50 }, expected: diceRtp(50) },
  { label: '勝率 88%（最高 RTP）', params: { chance: 88 }, expected: diceRtp(88) },
  { label: '勝率 90%', params: { chance: 90 }, expected: diceRtp(90) },
  { label: '勝率 20%', params: { chance: 20 }, expected: diceRtp(20), rounds: 1_000_000 },
];
