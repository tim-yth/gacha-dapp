// 龍虎鬥 (dragon tiger). One 52-card deck; dragon and tiger get one card each
// (A lowest, K highest, suits don't count). Rules as legacy:
// payoutMult: dragon / tiger win 1.98 · tie bet 16.83 · on a tie dragon/tiger bets push (1.00).
// Exact: P(tie) = 3/51 → dragon/tiger EV 0.99059, tie EV 0.99000.
import type { Rng } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1 … K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

export type DragonTigerSide = 'dragon' | 'tiger' | 'tie';
export interface DragonTigerParams { side: DragonTigerSide }

export interface DragonTigerView {
  side: DragonTigerSide;
  dragon: Card;
  tiger: Card;
  winner: DragonTigerSide;
  payoutMult: number;
}

interface DragonTigerState { view: DragonTigerView }

export const DRAGON_TIGER_PAY: Record<DragonTigerSide, number> = { dragon: 1.98, tiger: 1.98, tie: 16.83 };
export const DRAGON_TIGER_SIDE_LABEL: Record<DragonTigerSide, string> = { dragon: '龍', tiger: '虎', tie: '和' };
const SIDES: readonly DragonTigerSide[] = ['dragon', 'tiger', 'tie'];

export function cardOf(code: number): Card {
  return { rank: (code % 13) + 1, suit: Math.floor(code / 13) % 4 };
}

export function rankLabel(rank: number): string {
  return rank === 1 ? 'A' : rank === 11 ? 'J' : rank === 12 ? 'Q' : rank === 13 ? 'K' : String(rank);
}

export function dragonTigerWinner(dragon: Card, tiger: Card): DragonTigerSide {
  if (dragon.rank === tiger.rank) return 'tie';
  return dragon.rank > tiger.rank ? 'dragon' : 'tiger';
}

export function dragonTigerPayout(side: DragonTigerSide, winner: DragonTigerSide): number {
  if (winner === 'tie') return side === 'tie' ? DRAGON_TIGER_PAY.tie : 1;
  return side === winner ? DRAGON_TIGER_PAY[side] : 0;
}

function parseParams(raw: unknown): DragonTigerParams {
  const side = raw && typeof raw === 'object' ? (raw as { side?: unknown }).side : undefined;
  if (typeof side !== 'string' || !(SIDES as readonly string[]).includes(side)) bad('請選擇押龍、押虎或押和。');
  return { side: side as DragonTigerSide };
}

/** Cards drawn one at a time without replacement (partial Fisher–Yates, one float per card). */
function shoe(rng: Rng, size: number): () => number {
  const idx = Array.from({ length: size }, (_, i) => i);
  let pos = 0;
  return () => {
    const j = pos + rng.int(size - pos);
    const c = idx[j];
    idx[j] = idx[pos];
    idx[pos] = c;
    pos++;
    return c;
  };
}

function start(rng: Rng, params: DragonTigerParams): Step<DragonTigerState, DragonTigerView> {
  // Two cards without replacement from one deck.
  const next = shoe(rng, 52);
  const dragon = cardOf(next());
  const tiger = cardOf(next());
  const winner = dragonTigerWinner(dragon, tiger);
  const payoutMult = dragonTigerPayout(params.side, winner);
  const view: DragonTigerView = { side: params.side, dragon, tiger, winner, payoutMult };
  const summary = `龍 ${rankLabel(dragon.rank)} · 虎 ${rankLabel(tiger.rank)} · 押${DRAGON_TIGER_SIDE_LABEL[params.side]}`;
  return { state: { view }, view, stakeUnits: 1, done: true, outcome: { payoutMult, summary } };
}

export const engine: GameEngine<DragonTigerParams, DragonTigerState, never, DragonTigerView> = {
  id: 'dragontiger',
  parseParams,
  start,
  maxPayoutMult: (p) => DRAGON_TIGER_PAY[p.side],
};

export const rtpCases: RtpCase[] = [
  { label: '押龍', params: { side: 'dragon' }, expected: 0.9906 },
  { label: '押虎', params: { side: 'tiger' }, expected: 0.9906 },
  { label: '押和', params: { side: 'tie' }, expected: 0.99 },
];
