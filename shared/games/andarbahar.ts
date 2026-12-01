// 安達巴哈 (andar bahar). One 52-card deck: the middle card is turned up, then
// cards go alternately to andar (first) and bahar until one matches the middle
// card's rank; that side wins. Rules as legacy.
// payoutMult: andar 1.93 · bahar 2.04. Exact: P(andar) = 0.51500 → EV 0.99395 / 0.98940.
import type { Rng } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1 … K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

export type AndarBaharSide = 'andar' | 'bahar';
export interface AndarBaharParams { side: AndarBaharSide }

export interface AndarBaharView {
  side: AndarBaharSide;
  /** The middle card. */
  joker: Card;
  /** Cards in the order dealt; andar gets cards 1, 3, 5 …, bahar 2, 4, 6 … */
  andar: Card[];
  bahar: Card[];
  winner: AndarBaharSide;
  /** Cards dealt after the middle card (the last one is the match). */
  dealt: number;
  payoutMult: number;
}

interface AndarBaharState { view: AndarBaharView }

export const ANDAR_BAHAR_PAY: Record<AndarBaharSide, number> = { andar: 1.93, bahar: 2.04 };
export const ANDAR_BAHAR_SIDE_LABEL: Record<AndarBaharSide, string> = { andar: '安達', bahar: '巴哈' };

export function cardOf(code: number): Card {
  return { rank: (code % 13) + 1, suit: Math.floor(code / 13) % 4 };
}

export function rankLabel(rank: number): string {
  return rank === 1 ? 'A' : rank === 11 ? 'J' : rank === 12 ? 'Q' : rank === 13 ? 'K' : String(rank);
}

/** Exact probability that andar wins (first match lands on an odd position among the other 51 cards). */
export function andarWinChance(): number {
  // P(first of the 3 matching cards is at position k) = C(51 − k, 2) / C(51, 3)
  const total = (51 * 50 * 49) / 6;
  let p = 0;
  for (let k = 1; k <= 49; k += 2) p += ((51 - k) * (50 - k)) / 2 / total;
  return p;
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

/** Deal until a card matches the joker's rank. */
export function dealAndarBahar(joker: Card, draw: () => Card): { andar: Card[]; bahar: Card[]; winner: AndarBaharSide } {
  const andar: Card[] = [];
  const bahar: Card[] = [];
  for (let i = 0; i < 51; i++) {
    const c = draw();
    const side: AndarBaharSide = i % 2 === 0 ? 'andar' : 'bahar';
    (side === 'andar' ? andar : bahar).push(c);
    if (c.rank === joker.rank) return { andar, bahar, winner: side };
  }
  // Unreachable with a full deck: three cards of the joker's rank remain.
  return bad('牌已經發完了。');
}

function parseParams(raw: unknown): AndarBaharParams {
  const side = raw && typeof raw === 'object' ? (raw as { side?: unknown }).side : undefined;
  if (side !== 'andar' && side !== 'bahar') bad('請選擇押安達或押巴哈。');
  return { side: side as AndarBaharSide };
}

function start(rng: Rng, params: AndarBaharParams): Step<AndarBaharState, AndarBaharView> {
  const next = shoe(rng, 52);
  const joker = cardOf(next());
  const { andar, bahar, winner } = dealAndarBahar(joker, () => cardOf(next()));
  const payoutMult = params.side === winner ? ANDAR_BAHAR_PAY[params.side] : 0;
  const dealt = andar.length + bahar.length;
  const view: AndarBaharView = { side: params.side, joker, andar, bahar, winner, dealt, payoutMult };
  const summary = `中間牌 ${rankLabel(joker.rank)} · 第 ${dealt} 張${ANDAR_BAHAR_SIDE_LABEL[winner]}配對 · 押${ANDAR_BAHAR_SIDE_LABEL[params.side]}`;
  return { state: { view }, view, stakeUnits: 1, done: true, outcome: { payoutMult, summary } };
}

export const engine: GameEngine<AndarBaharParams, AndarBaharState, never, AndarBaharView> = {
  id: 'andarbahar',
  parseParams,
  start,
  maxPayoutMult: (p) => ANDAR_BAHAR_PAY[p.side],
};

export const rtpCases: RtpCase[] = [
  { label: '押安達', params: { side: 'andar' }, expected: 0.994 },
  { label: '押巴哈', params: { side: 'bahar' }, expected: 0.9894 },
];
