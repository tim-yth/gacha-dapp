// 猜大小 (hilo). Infinite deck as legacy: every card is drawn uniformly from a
// full 52-card deck (rank uniform 1–13, A lowest … K highest). Guess whether
// the next card is higher or lower than the current one; a card of the same
// rank is a push (「同點退回」: nothing is won or lost, the new card becomes the
// current card and you guess again). Cash out any time after at least one
// correct guess.
//
// Legacy bug fixed: legacy priced a guess as 0.99 ÷ P(strictly higher) with
// P counted over 13 ranks, but a same-rank card is a free redraw, so a guess
// really wins with P(win | not same) = k / 12 (k = winning ranks) and paid
// 0.99 × 13/12 ≈ 1.0725 per step (house loses). Now step = 0.99 × 12 / k
// (2 decimals), so each guess returns 99.00–99.33%.
// Multipliers are kept in integer cents so client and server round identically.
import type { Rng } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1 … K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

export type HiloParams = Record<string, never>;
export type HiloGuess = 'hi' | 'lo';
export interface HiloAction { type: 'hi' | 'lo' | 'skip' | 'cashout' }

/** Highest multiplier; reaching it cashes out automatically (max-payout limit). */
export const HILO_MAX_MULT = 100;
/** Free skips per round (the deck is infinite, so skipping never changes the odds of a guess). */
export const HILO_MAX_SKIPS = 52;
const MAX_CENTS = HILO_MAX_MULT * 100;
/** Cards kept in the view's history strip. */
const HISTORY_KEEP = 24;

export interface HiloOption {
  /** Chance this guess wins (same rank is redrawn, so out of 12). */
  chance: number;
  /** This step's multiplier. */
  stepMult: number;
  /** Total multiplier after a correct guess. */
  nextMult: number;
}

export interface HiloHistoryItem {
  card: Card;
  /** Guess that led to this card (null for the first card). */
  guess: HiloGuess | null;
  result: 'start' | 'win' | 'push' | 'lose' | 'skip';
  /** Total multiplier after this card. */
  mult: number;
}

export interface HiloView {
  /** Current card (the last card drawn). */
  card: Card;
  mult: number;
  /** Correct guesses so far. */
  level: number;
  /** Most recent cards, oldest first (at most 24). */
  history: HiloHistoryItem[];
  /** Options for the next guess; null when it can't win (no higher than K / lower than A). Null when done. */
  hi: HiloOption | null;
  lo: HiloOption | null;
  canCashOut: boolean;
  /** Skips left this round (0 when done). */
  skipsLeft: number;
  /** How the round ended: cashed out, reached the limit (auto cash-out) or lost. Null while active. */
  end: 'cashout' | 'limit' | 'lose' | null;
  payoutMult: number | null;
}

interface HiloHistoryRec { code: number; guess: HiloGuess | null; result: HiloHistoryItem['result']; multC: number }

interface HiloState {
  cur: number;
  multC: number;
  level: number;
  history: HiloHistoryRec[];
  end: HiloView['end'];
  /** Cards skipped so far (missing in rounds started before skipping existed). */
  skips?: number;
}

export function cardOf(code: number): Card {
  return { rank: (code % 13) + 1, suit: Math.floor(code / 13) % 4 };
}

export function rankLabel(rank: number): string {
  return rank === 1 ? 'A' : rank === 11 ? 'J' : rank === 12 ? 'Q' : rank === 13 ? 'K' : String(rank);
}

/** Winning ranks for a guess from `rank` (out of the 12 other ranks). */
export function hiloWins(rank: number, guess: HiloGuess): number {
  return guess === 'hi' ? 13 - rank : rank - 1;
}

/** Step multiplier in cents for k winning ranks: round(0.99 × 12 / k, 2). */
function stepCents(k: number): number {
  return Math.round(1188 / k);
}

/** Step multiplier for a guess from `rank`, or 0 if it can't win. */
export function hiloStepMult(rank: number, guess: HiloGuess): number {
  const k = hiloWins(rank, guess);
  return k > 0 ? stepCents(k) / 100 : 0;
}

function mulCents(multC: number, stepC: number): number {
  return Math.min(MAX_CENTS, Math.round((multC * stepC) / 100));
}

function option(rank: number, guess: HiloGuess, multC: number): HiloOption | null {
  const k = hiloWins(rank, guess);
  if (k <= 0) return null;
  const s = stepCents(k);
  return { chance: k / 12, stepMult: s / 100, nextMult: mulCents(multC, s) / 100 };
}

function makeView(s: HiloState): HiloView {
  const card = cardOf(s.cur);
  const active = s.end === null;
  return {
    card,
    mult: s.multC / 100,
    level: s.level,
    history: s.history.map((h) => ({ card: cardOf(h.code), guess: h.guess, result: h.result, mult: h.multC / 100 })),
    hi: active ? option(card.rank, 'hi', s.multC) : null,
    lo: active ? option(card.rank, 'lo', s.multC) : null,
    canCashOut: active && s.level > 0,
    skipsLeft: active ? Math.max(0, HILO_MAX_SKIPS - (s.skips ?? 0)) : 0,
    end: s.end,
    payoutMult: active ? null : s.end === 'lose' ? 0 : s.multC / 100,
  };
}

function toStep(s: HiloState): Step<HiloState, HiloView> {
  const view = makeView(s);
  if (s.end === null) return { state: s, view, stakeUnits: 1, done: false };
  const m = (s.multC / 100).toFixed(2);
  const summary = s.end === 'lose'
    ? `第 ${s.level + 1} 關猜錯`
    : s.end === 'limit'
      ? `連過 ${s.level} 關 · 到達上限 ${m}x`
      : `連過 ${s.level} 關 · 領取 ${m}x`;
  return { state: s, view, stakeUnits: 1, done: true, outcome: { payoutMult: view.payoutMult ?? 0, summary } };
}

function push(history: HiloHistoryRec[], rec: HiloHistoryRec): HiloHistoryRec[] {
  const h = history.concat(rec);
  return h.length > HISTORY_KEEP ? h.slice(h.length - HISTORY_KEEP) : h;
}

function parseParams(raw: unknown): HiloParams {
  if (raw !== undefined && raw !== null && typeof raw !== 'object') bad('這一局的設定不正確。');
  return {};
}

function parseAction(raw: unknown): HiloAction {
  const type = raw && typeof raw === 'object' ? (raw as { type?: unknown }).type : undefined;
  if (type === 'hi' || type === 'lo' || type === 'skip' || type === 'cashout') return { type };
  return bad('請猜大或猜小、跳過，或是領取。');
}

function start(rng: Rng): Step<HiloState, HiloView> {
  const cur = rng.int(52);
  return toStep({ cur, multC: 100, level: 0, history: [{ code: cur, guess: null, result: 'start', multC: 100 }], end: null });
}

function act(rng: Rng, prev: HiloState, action: HiloAction): Step<HiloState, HiloView> {
  if (prev.end !== null) bad('這一局已經結束。');
  if (action.type === 'cashout') {
    if (prev.level < 1) bad('至少猜對一次才能領取。');
    return toStep({ ...prev, end: 'cashout' });
  }
  if (action.type === 'skip') {
    // Swap the current card for a fresh one; the multiplier and level stay as they are.
    const skips = prev.skips ?? 0;
    if (skips >= HILO_MAX_SKIPS) bad('這一局跳過的次數到上限了。');
    const next = rng.int(52);
    return toStep({ ...prev, cur: next, skips: skips + 1, history: push(prev.history, { code: next, guess: null, result: 'skip', multC: prev.multC }) });
  }
  const guess = action.type;
  const rank = cardOf(prev.cur).rank;
  const k = hiloWins(rank, guess);
  if (k <= 0) bad(guess === 'hi' ? '已經是最大的 K，請猜小。' : '已經是最小的 A，請猜大。');
  const next = rng.int(52);
  const nr = cardOf(next).rank;
  if (nr === rank) {
    // Same rank: push, the new card becomes the current card.
    return toStep({ ...prev, cur: next, history: push(prev.history, { code: next, guess, result: 'push', multC: prev.multC }) });
  }
  const win = guess === 'hi' ? nr > rank : nr < rank;
  if (!win) {
    return toStep({ ...prev, cur: next, history: push(prev.history, { code: next, guess, result: 'lose', multC: 0 }), end: 'lose' });
  }
  const multC = mulCents(prev.multC, stepCents(k));
  const level = prev.level + 1;
  return toStep({
    cur: next,
    multC,
    level,
    history: push(prev.history, { code: next, guess, result: 'win', multC }),
    end: multC >= MAX_CENTS ? 'limit' : null,
    skips: prev.skips, // the per-round skip limit counts across wins
  });
}

export const engine: GameEngine<HiloParams, HiloState, HiloAction, HiloView> = {
  id: 'hilo',
  parseParams,
  parseAction,
  start,
  act,
  maxPayoutMult: () => HILO_MAX_MULT,
};

/** Policy for RTP checks: guess the likelier side, cash out after `wins` correct guesses. */
function likelierSide(wins: number) {
  return (view: HiloView) => {
    if (view.level >= wins) return { type: 'cashout' };
    const hi = view.hi?.chance ?? 0;
    const lo = view.lo?.chance ?? 0;
    return { type: hi >= lo ? 'hi' : 'lo' };
  };
}

// Exact values (see hilo.test.ts): 1 win 0.99103, 3 wins 0.97414. With "skip this card" the best any
// strategy can do is 99.33% (skip until a 5 or 9 shows, guess the long side, cash out at 1.49x;
// docs/audit/B.md).
export const rtpCases: RtpCase[] = [
  { label: '猜勝率高的一邊，對 1 次領取', params: {}, policy: likelierSide(1), expected: 0.991 },
  { label: '猜勝率高的一邊，對 3 次領取', params: {}, policy: likelierSide(3), expected: 0.974 },
];
