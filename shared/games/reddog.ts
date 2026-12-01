// 紅狗 (red dog). One 52-card deck, A lowest … K highest. Two cards are turned
// up; a pair or two consecutive ranks is a push (1.00, no third card). Otherwise
// the spread (ranks strictly between) sets the payout and a third card is
// drawn: strictly between wins. No raise step (as legacy).
// payoutMult: spread 1 → 6.95 · 2 → 5.79 · 3 → 3.48 · 4+ → 2.32 (the corrected
// table for the exact 52×51 model; legacy first used a with-replacement model).
// Exact EV 0.99051.
import type { Rng } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1 … K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

export type RedDogParams = Record<string, never>;
export type RedDogKind = 'pair' | 'consecutive' | 'spread';

export interface RedDogView {
  /** The two cards turned up first. */
  first: Card;
  second: Card;
  /** Third card (null on a push). */
  third: Card | null;
  kind: RedDogKind;
  /** Ranks strictly between the two cards (0 for pair / consecutive). */
  spread: number;
  /** payoutMult if the third card lands between (1 on a push). */
  pay: number;
  win: boolean;
  payoutMult: number;
}

interface RedDogState { view: RedDogView }

/** Payout by spread (× bet, stake included). */
export function redDogPay(spread: number): number {
  if (spread <= 0) return 1;
  if (spread === 1) return 6.95;
  if (spread === 2) return 5.79;
  if (spread === 3) return 3.48;
  return 2.32;
}

export const RED_DOG_TABLE: { label: string; mult: number }[] = [
  { label: '間隔 1 張', mult: 6.95 },
  { label: '間隔 2 張', mult: 5.79 },
  { label: '間隔 3 張', mult: 3.48 },
  { label: '間隔 4 張以上', mult: 2.32 },
  { label: '對子或連號（退回）', mult: 1 },
];

export function cardOf(code: number): Card {
  return { rank: (code % 13) + 1, suit: Math.floor(code / 13) % 4 };
}

export function rankLabel(rank: number): string {
  return rank === 1 ? 'A' : rank === 11 ? 'J' : rank === 12 ? 'Q' : rank === 13 ? 'K' : String(rank);
}

/** Classify the first two cards. */
export function redDogSpread(a: Card, b: Card): { kind: RedDogKind; spread: number } {
  if (a.rank === b.rank) return { kind: 'pair', spread: 0 };
  const gap = Math.abs(a.rank - b.rank) - 1;
  if (gap === 0) return { kind: 'consecutive', spread: 0 };
  return { kind: 'spread', spread: gap };
}

/** Settle given all cards (third ignored on a push). */
export function settleRedDog(first: Card, second: Card, third: Card | null): RedDogView {
  const { kind, spread } = redDogSpread(first, second);
  if (kind !== 'spread' || !third) return { first, second, third: null, kind, spread, pay: 1, win: false, payoutMult: 1 };
  const lo = Math.min(first.rank, second.rank);
  const hi = Math.max(first.rank, second.rank);
  const pay = redDogPay(spread);
  const win = third.rank > lo && third.rank < hi;
  return { first, second, third, kind, spread, pay, win, payoutMult: win ? pay : 0 };
}

function parseParams(raw: unknown): RedDogParams {
  if (raw !== undefined && raw !== null && typeof raw !== 'object') bad('這一局的設定不正確。');
  return {};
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

function start(rng: Rng): Step<RedDogState, RedDogView> {
  // One deck: two cards, then a third only if needed.
  const next = shoe(rng, 52);
  const draw = () => cardOf(next());
  const first = draw();
  const second = draw();
  const third = redDogSpread(first, second).kind === 'spread' ? draw() : null;
  const view = settleRedDog(first, second, third);
  let summary: string;
  if (view.kind === 'pair') summary = `對子 ${rankLabel(first.rank)} · 退回`;
  else if (view.kind === 'consecutive') summary = `連號 ${rankLabel(Math.min(first.rank, second.rank))}–${rankLabel(Math.max(first.rank, second.rank))} · 退回`;
  else summary = `間隔 ${view.spread} · 第三張 ${rankLabel(view.third!.rank)} · ${view.win ? '落在中間' : '沒落在中間'}`;
  return { state: { view }, view, stakeUnits: 1, done: true, outcome: { payoutMult: view.payoutMult, summary } };
}

export const engine: GameEngine<RedDogParams, RedDogState, never, RedDogView> = {
  id: 'reddog',
  parseParams,
  start,
  maxPayoutMult: () => 6.95,
};

export const rtpCases: RtpCase[] = [{ label: '每一局', params: {}, expected: 0.9905 }];
