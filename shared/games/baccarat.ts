// 百家樂 (baccarat). 8-deck shoe (416 cards) drawn without replacement, standard
// third-card tableau. Legacy had a banker-draw bug (when the player stood the
// banker's rule looked at the player's points); this follows the standard
// tableau, as the fixed legacy game and legacy/simulate-rtp.ts do.
// payoutMult: player 2.00 · banker 1.95 · tie 9.00; on a tie player/banker bets push (1.00).
import type { Rng } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1 … K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

export type BaccaratSide = 'player' | 'banker' | 'tie';
export interface BaccaratParams { side: BaccaratSide }

export interface BaccaratView {
  side: BaccaratSide;
  /** Player hand in deal order (2 or 3 cards). */
  player: Card[];
  /** Banker hand in deal order (2 or 3 cards). */
  banker: Card[];
  playerPoints: number;
  bankerPoints: number;
  winner: BaccaratSide;
  /** Either side had 8 or 9 on two cards. */
  natural: boolean;
  payoutMult: number;
}

interface BaccaratState { view: BaccaratView }

export const BACCARAT_DECKS = 8;
export const BACCARAT_PAY: Record<BaccaratSide, number> = { player: 2, banker: 1.95, tie: 9 };
export const BACCARAT_SIDE_LABEL: Record<BaccaratSide, string> = { player: '閒', banker: '莊', tie: '和' };
const SIDES: readonly BaccaratSide[] = ['player', 'banker', 'tie'];

export function cardOf(code: number): Card {
  return { rank: (code % 13) + 1, suit: Math.floor(code / 13) % 4 };
}

/** Baccarat value of one card: A 1, 2–9 face value, 10/J/Q/K 0. */
export function baccaratCardValue(rank: number): number {
  return rank >= 10 ? 0 : rank;
}

export function baccaratPoints(cards: readonly Card[]): number {
  let t = 0;
  for (const c of cards) t += baccaratCardValue(c.rank);
  return t % 10;
}

/** Banker draws a third card? `playerThird` is null when the player stood. */
export function bankerDraws(bankerPoints: number, playerThird: Card | null): boolean {
  if (playerThird === null) return bankerPoints <= 5;
  const t = baccaratCardValue(playerThird.rank);
  if (bankerPoints <= 2) return true;
  if (bankerPoints === 3) return t !== 8;
  if (bankerPoints === 4) return t >= 2 && t <= 7;
  if (bankerPoints === 5) return t >= 4 && t <= 7;
  if (bankerPoints === 6) return t === 6 || t === 7;
  return false;
}

/** Play one coup with cards from `draw` (P1, B1, P2, B2, then third cards by the tableau). */
export function playCoup(draw: () => Card): { player: Card[]; banker: Card[]; natural: boolean } {
  const p1 = draw();
  const b1 = draw();
  const p2 = draw();
  const b2 = draw();
  const player = [p1, p2];
  const banker = [b1, b2];
  const pv = baccaratPoints(player);
  const bv = baccaratPoints(banker);
  const natural = pv >= 8 || bv >= 8;
  if (!natural) {
    let third: Card | null = null;
    if (pv <= 5) {
      third = draw();
      player.push(third);
    }
    if (bankerDraws(bv, third)) banker.push(draw());
  }
  return { player, banker, natural };
}

/** payoutMult for a bet given the winner. */
export function baccaratPayout(side: BaccaratSide, winner: BaccaratSide): number {
  if (winner === 'tie') return side === 'tie' ? BACCARAT_PAY.tie : 1;
  return side === winner ? BACCARAT_PAY[side] : 0;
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

function parseParams(raw: unknown): BaccaratParams {
  const side = raw && typeof raw === 'object' ? (raw as { side?: unknown }).side : undefined;
  if (typeof side !== 'string' || !(SIDES as readonly string[]).includes(side)) bad('請選擇押閒、押莊或押和。');
  return { side: side as BaccaratSide };
}

function start(rng: Rng, params: BaccaratParams): Step<BaccaratState, BaccaratView> {
  const next = shoe(rng, 52 * BACCARAT_DECKS);
  const coup = playCoup(() => cardOf(next()));
  const playerPoints = baccaratPoints(coup.player);
  const bankerPoints = baccaratPoints(coup.banker);
  const winner: BaccaratSide = playerPoints === bankerPoints ? 'tie' : playerPoints > bankerPoints ? 'player' : 'banker';
  const payoutMult = baccaratPayout(params.side, winner);
  const view: BaccaratView = { side: params.side, player: coup.player, banker: coup.banker, playerPoints, bankerPoints, winner, natural: coup.natural, payoutMult };
  const summary = `閒 ${playerPoints} · 莊 ${bankerPoints} · 押${BACCARAT_SIDE_LABEL[params.side]}`;
  return { state: { view }, view, stakeUnits: 1, done: true, outcome: { payoutMult, summary } };
}

export const engine: GameEngine<BaccaratParams, BaccaratState, never, BaccaratView> = {
  id: 'baccarat',
  parseParams,
  start,
  maxPayoutMult: (p) => BACCARAT_PAY[p.side],
};

// Exact 8-deck values (see baccarat.test.ts): player 0.98765, banker 0.98942, tie 0.85641.
export const rtpCases: RtpCase[] = [
  { label: '押閒', params: { side: 'player' }, expected: 0.9876 },
  { label: '押莊', params: { side: 'banker' }, expected: 0.9894 },
  { label: '押和', params: { side: 'tie' }, expected: 0.8564 },
];
