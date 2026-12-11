// 21 點 (blackjack). A six-deck shoe shuffled every round; the dealer checks
// for Blackjack right after the deal (a natural on either side ends the round)
// and stands on all 17s. Actions: hit / stand / double (first two cards of a
// hand, one more card) / split. No insurance or surrender.
// Split: first two cards of equal value (10, J, Q, K all count 10), once per
// round, one more base bet. The second hand gets its second card when the first
// is finished. Split aces take one card each and stand. A split hand's 21 on two
// cards is not Blackjack (pays 2.00). DOUBLE_AFTER_SPLIT says whether a split
// hand may double.
// Rounds started before split existed sent no params: they play the old table
// (one 52-card deck, no split) so their replays still match.
// payoutMult (× base bet) per hand: lose 0 · push 1.00 · win 2.00 · Blackjack 2.50 ·
// both Blackjack 1.00. A doubled hand has stakeUnits 2: lose 0 · push 2.00 · win 4.00.
// A split round pays the sum of its two hands.
import type { Rng } from '../fair';
import { shuffle } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1, J = 11, Q = 12, K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

/** Decks in the shoe: 6, or 1 for the old no-split table. */
export interface BlackjackParams { decks: 1 | 6 }
export interface BlackjackAction { type: 'hit' | 'stand' | 'double' | 'split' }

export const SHOE_DECKS = 6;
/** A split hand may double on its first two cards. */
export const DOUBLE_AFTER_SPLIT = true;

export type BlackjackResult =
  | 'blackjack' // player natural, 2.50
  | 'bothBlackjack' // push 1.00
  | 'dealerBlackjack' // lose
  | 'bust' // player over 21
  | 'dealerBust' // win
  | 'win'
  | 'push'
  | 'lose';

export interface BlackjackHandView {
  cards: Card[];
  total: number;
  /** At least one ace still counts as 11. */
  soft: boolean;
  doubled: boolean;
  /** Set when done. */
  result: BlackjackResult | null;
  /** Set when done (× base bet, this hand only). */
  payoutMult: number | null;
}

export interface BlackjackView {
  /** Your hands: one, or two after a split (played left to right). */
  hands: BlackjackHandView[];
  /** Hand being played (the last one once the round is over). */
  active: number;
  split: boolean;
  /** The hand being played (same as hands[active]). */
  player: Card[];
  playerTotal: number;
  playerSoft: boolean;
  doubled: boolean;
  /** Active: the up card only. Done: the dealer's whole hand. */
  dealer: Card[];
  /** The dealer's second card is still face down (active rounds). */
  holeHidden: boolean;
  /** Active: value of the up card. Done: the dealer's final total. */
  dealerTotal: number;
  dealerSoft: boolean;
  /** Double is allowed now (first two cards of the hand being played). */
  canDouble: boolean;
  /** Split is allowed now (first two cards of equal value, no split yet). */
  canSplit: boolean;
  /** Set when done. A split round reports win / push / lose for the two hands together. */
  result: BlackjackResult | null;
  /** Set when done (× base bet, all hands). */
  payoutMult: number | null;
}

interface BlackjackState {
  /** 6, or 1 on the old no-split table. */
  decks: number;
  /** Shuffled card codes (0 to 52 × decks − 1; the same card can show up once per deck). */
  deck: number[];
  /** Next card to deal. */
  pos: number;
  /** One hand, or two after a split. */
  hands: number[][];
  /** Per hand: doubled (2 base bets). */
  doubled: boolean[];
  /** Hand being played. */
  active: number;
  dealer: number[];
  done: boolean;
}

/** Payout table shown to players (× base bet). */
export const BLACKJACK_PAYOUTS: { label: string; mult: number }[] = [
  { label: 'Blackjack（頭兩張就是 21 點）', mult: 2.5 },
  { label: '贏莊家', mult: 2 },
  { label: '平手', mult: 1 },
  { label: '輸或爆牌', mult: 0 },
  { label: '加倍後贏', mult: 4 },
  { label: '加倍後平手', mult: 2 },
];

const shoeOf = (decks: number): number[] => Array.from({ length: 52 * decks }, (_, i) => i);

export function cardOf(code: number): Card {
  return { rank: (code % 13) + 1, suit: Math.floor(code / 13) % 4 };
}

/** Card value: A 11 (or 1), J/Q/K 10. */
export function cardPoints(rank: number): number {
  return rank === 1 ? 11 : Math.min(rank, 10);
}

/** Best total of a hand; soft = an ace still counts as 11. */
export function handTotal(cards: readonly Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += cardPoints(c.rank);
    if (c.rank === 1) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export function isNatural(cards: readonly Card[]): boolean {
  return cards.length === 2 && handTotal(cards).total === 21;
}

/** Settle one finished hand. Naturals only count on the first two cards of an unsplit hand. */
export function settleBlackjack(player: readonly Card[], dealer: readonly Card[], doubled: boolean, split = false): { result: BlackjackResult; payoutMult: number } {
  const units = doubled ? 2 : 1;
  const pNat = !doubled && !split && isNatural(player);
  const dNat = isNatural(dealer);
  const pt = handTotal(player).total;
  const dt = handTotal(dealer).total;
  if (pNat && dNat) return { result: 'bothBlackjack', payoutMult: 1 };
  if (pNat) return { result: 'blackjack', payoutMult: 2.5 };
  if (dNat) return { result: 'dealerBlackjack', payoutMult: 0 };
  if (pt > 21) return { result: 'bust', payoutMult: 0 };
  if (dt > 21) return { result: 'dealerBust', payoutMult: 2 * units };
  if (pt > dt) return { result: 'win', payoutMult: 2 * units };
  if (pt === dt) return { result: 'push', payoutMult: units };
  return { result: 'lose', payoutMult: 0 };
}

function summaryFor(result: BlackjackResult, player: readonly Card[], dealer: readonly Card[], doubled: boolean): string {
  const pt = handTotal(player).total;
  const dt = handTotal(dealer).total;
  const tail = doubled ? ' · 加倍' : '';
  switch (result) {
    case 'bothBlackjack': return '雙方都是 Blackjack · 平手';
    case 'blackjack': return `你 Blackjack · 莊家 ${dt}`;
    case 'dealerBlackjack': return `莊家 Blackjack · 你 ${pt}`;
    case 'bust': return `你 ${pt} 爆牌${tail}`;
    case 'dealerBust': return `莊家 ${dt} 爆牌 · 你 ${pt}${tail}`;
    default: return `莊家 ${dt} · 你 ${pt}${tail}`;
  }
}

/** "分牌 · 莊家 19 · 你 20／22 爆牌" */
function splitSummary(hands: readonly BlackjackHandView[], dealer: readonly Card[]): string {
  const dt = handTotal(dealer).total;
  const parts = hands.map((h) => `${h.total}${h.total > 21 ? ' 爆牌' : ''}${h.doubled ? '（加倍）' : ''}`);
  return `分牌 · 莊家 ${dt}${dt > 21 ? ' 爆牌' : ''} · 你 ${parts.join('／')}`;
}

const cardsOf = (codes: readonly number[]): Card[] => codes.map(cardOf);
const totalOf = (codes: readonly number[]): number => handTotal(cardsOf(codes)).total;

function deal(s: BlackjackState): number {
  if (s.pos >= s.deck.length) bad('牌已經發完了。');
  return s.deck[s.pos++];
}

function isSplit(s: BlackjackState): boolean {
  return s.hands.length > 1;
}

/** Split aces take one card each and stand. */
function splitAces(s: BlackjackState): boolean {
  return isSplit(s) && cardOf(s.hands[0][0]).rank === 1;
}

function stakeUnitsOf(s: BlackjackState): number {
  return s.doubled.reduce((n, d) => n + (d ? 2 : 1), 0);
}

function canDouble(s: BlackjackState): boolean {
  return !s.done && s.hands[s.active].length === 2 && !s.doubled[s.active] && (!isSplit(s) || DOUBLE_AFTER_SPLIT);
}

function canSplit(s: BlackjackState): boolean {
  if (s.done || s.decks === 1 || isSplit(s) || s.hands[0].length !== 2) return false;
  const [a, b] = cardsOf(s.hands[0]);
  return cardPoints(a.rank) === cardPoints(b.rank);
}

function makeView(s: BlackjackState): BlackjackView {
  const split = isSplit(s);
  const fullDealer = cardsOf(s.dealer);
  const dealer = s.done ? fullDealer : fullDealer.slice(0, 1);
  const d = handTotal(dealer);
  const hands: BlackjackHandView[] = s.hands.map((codes, i) => {
    const cards = cardsOf(codes);
    const t = handTotal(cards);
    const settled = s.done ? settleBlackjack(cards, fullDealer, s.doubled[i], split) : null;
    return { cards, total: t.total, soft: t.soft, doubled: s.doubled[i], result: settled?.result ?? null, payoutMult: settled?.payoutMult ?? null };
  });
  const cur = hands[s.active];
  let result: BlackjackResult | null = null;
  let payoutMult: number | null = null;
  if (s.done) {
    payoutMult = hands.reduce((sum, h) => sum + (h.payoutMult ?? 0), 0);
    const units = stakeUnitsOf(s);
    result = !split ? hands[0].result : payoutMult > units ? 'win' : payoutMult === units ? 'push' : 'lose';
  }
  return {
    hands,
    active: s.active,
    split,
    player: cur.cards,
    playerTotal: cur.total,
    playerSoft: cur.soft,
    doubled: cur.doubled,
    dealer,
    holeHidden: !s.done,
    dealerTotal: d.total,
    dealerSoft: d.soft,
    canDouble: canDouble(s),
    canSplit: canSplit(s),
    result,
    payoutMult,
  };
}

function toStep(s: BlackjackState): Step<BlackjackState, BlackjackView> {
  const view = makeView(s);
  const units = stakeUnitsOf(s);
  if (!s.done) return { state: s, view, stakeUnits: units, done: false };
  const dealer = cardsOf(s.dealer);
  const summary = view.split ? splitSummary(view.hands, dealer) : summaryFor(view.result ?? 'lose', view.hands[0].cards, dealer, s.doubled[0]);
  return { state: s, view, stakeUnits: units, done: true, outcome: { payoutMult: view.payoutMult ?? 0, summary } };
}

/** Dealer draws to 17 or more (stands on soft 17), then the round is over. */
function dealerPlays(s: BlackjackState): void {
  while (totalOf(s.dealer) < 17) s.dealer.push(deal(s));
  s.done = true;
}

/** The hand being played is finished: deal the next split hand its second card,
 *  or (all hands finished) let the dealer play — unless every hand is bust. */
function nextHand(s: BlackjackState): void {
  for (s.active++; s.active < s.hands.length; s.active++) {
    const hand = s.hands[s.active];
    if (hand.length < 2) hand.push(deal(s));
    if (!splitAces(s) && totalOf(hand) < 21) return; // your move
  }
  s.active = s.hands.length - 1;
  if (s.hands.every((h) => totalOf(h) > 21)) s.done = true; // the dealer just turns the hole card
  else dealerPlays(s);
}

/** Rounds stored before split existed: one hand in `player`, one `doubled` flag. */
function upgrade(prev: BlackjackState): BlackjackState {
  if (Array.isArray(prev.hands)) return prev;
  const old = prev as unknown as { deck: number[]; pos: number; player: number[]; dealer: number[]; doubled: boolean; done: boolean };
  return { decks: 1, deck: old.deck, pos: old.pos, hands: [old.player], doubled: [old.doubled], active: 0, dealer: old.dealer, done: old.done };
}

function parseParams(raw: unknown): BlackjackParams {
  if (raw !== undefined && raw !== null && typeof raw !== 'object') bad('這一局的設定不正確。');
  const decks = (raw as { decks?: unknown } | null | undefined)?.decks;
  if (decks === undefined) return { decks: 1 };
  if (decks === SHOE_DECKS) return { decks: SHOE_DECKS };
  return bad('這一局的設定不正確。');
}

function parseAction(raw: unknown): BlackjackAction {
  const type = raw && typeof raw === 'object' ? (raw as { type?: unknown }).type : undefined;
  if (type === 'hit' || type === 'stand' || type === 'double' || type === 'split') return { type };
  return bad('請選擇叫牌、停牌、加倍或分牌。');
}

function start(rng: Rng, params: BlackjackParams): Step<BlackjackState, BlackjackView> {
  const deck = shuffle(rng, shoeOf(params.decks));
  // Deal order: player, dealer (up), player, dealer (hole).
  const s: BlackjackState = { decks: params.decks, deck, pos: 4, hands: [[deck[0], deck[2]]], doubled: [false], active: 0, dealer: [deck[1], deck[3]], done: false };
  // The dealer checks for Blackjack at once: any natural ends the round.
  if (isNatural(cardsOf(s.hands[0])) || isNatural(cardsOf(s.dealer))) s.done = true;
  return toStep(s);
}

function act(_rng: Rng, raw: BlackjackState, action: BlackjackAction): Step<BlackjackState, BlackjackView> {
  const prev = upgrade(raw);
  if (prev.done) bad('這一局已經結束。');
  const s: BlackjackState = { ...prev, hands: prev.hands.map((h) => h.slice()), doubled: prev.doubled.slice(), dealer: prev.dealer.slice() };
  const hand = s.hands[s.active];
  if (action.type === 'split') {
    if (!canSplit(s)) bad(s.decks === 1 ? '這一局的牌桌不能分牌，重新整理頁面後的新局就可以。' : isSplit(s) ? '每局只能分牌一次。' : '只有頭兩張點數一樣時可以分牌。');
    s.hands = [[hand[0]], [hand[1]]];
    s.doubled = [false, false];
    s.hands[0].push(deal(s));
    if (splitAces(s) || totalOf(s.hands[0]) === 21) nextHand(s);
    return toStep(s);
  }
  if (action.type === 'double') {
    if (!canDouble(s)) bad(isSplit(s) && !DOUBLE_AFTER_SPLIT ? '分牌後不能加倍。' : '只有拿到頭兩張牌時可以加倍。');
    s.doubled[s.active] = true;
    hand.push(deal(s));
    nextHand(s);
    return toStep(s);
  }
  if (action.type === 'hit') {
    hand.push(deal(s));
    if (totalOf(hand) >= 21) nextHand(s); // bust, or 21 stands automatically
    return toStep(s);
  }
  nextHand(s);
  return toStep(s);
}

export const engine: GameEngine<BlackjackParams, BlackjackState, BlackjackAction, BlackjackView> = {
  id: 'blackjack',
  parseParams,
  parseAction,
  start,
  act,
  // Shoe: two hands, each won doubled (or not, without double after split). Old table: one doubled hand.
  maxPayoutMult: (p) => (p.decks === 1 ? 4 : DOUBLE_AFTER_SPLIT ? 8 : 4),
  // The single-deck table (params {}) beats the six-deck shoe by 0.10% under perfect play (99.70%).
  isLegacy: (p) => p.decks === 1,
};

/** Split a pair? Six decks, dealer stands on soft 17. `d` = up card value (A = 11). */
function splitPair(rank: number, d: number): boolean {
  switch (cardPoints(rank)) {
    case 11: return true; // A, A
    case 10: return false;
    case 9: return d <= 9 && d !== 7;
    case 8: return true;
    case 7: return d <= 7;
    case 6: return DOUBLE_AFTER_SPLIT ? d <= 6 : d >= 3 && d <= 6;
    case 5: return false; // play as 10
    case 4: return DOUBLE_AFTER_SPLIT && d >= 5 && d <= 6;
    default: return DOUBLE_AFTER_SPLIT ? d <= 7 : d >= 4 && d <= 7; // 2, 2 and 3, 3
  }
}

/** Basic strategy for this rule set (double on any first two cards, split once),
 *  as used for the documented RTP (scripts/simulate.ts). */
export function basicStrategy(player: readonly Card[], up: Card, canDoubleNow: boolean, canSplitNow = false): BlackjackAction['type'] {
  const { total, soft } = handTotal(player);
  const d = up.rank === 1 ? 11 : Math.min(up.rank, 10);
  if (canSplitNow && player.length === 2 && splitPair(player[0].rank, d)) return 'split';
  if (soft) {
    if (total >= 19) return 'stand';
    if (total === 18) {
      if (canDoubleNow && d >= 3 && d <= 6) return 'double';
      return d <= 8 ? 'stand' : 'hit';
    }
    if (total === 17) return canDoubleNow && d >= 3 && d <= 6 ? 'double' : 'hit';
    if (total >= 15) return canDoubleNow && d >= 4 && d <= 6 ? 'double' : 'hit';
    return canDoubleNow && d >= 5 && d <= 6 ? 'double' : 'hit';
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return d <= 6 ? 'stand' : 'hit';
  if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  if (total === 11) return canDoubleNow && d <= 10 ? 'double' : 'hit';
  if (total === 10) return canDoubleNow && d <= 9 ? 'double' : 'hit';
  if (total === 9) return canDoubleNow && d >= 3 && d <= 6 ? 'double' : 'hit';
  return 'hit';
}

const policy = (view: BlackjackView) => ({ type: basicStrategy(view.player, view.dealer[0], view.canDouble, view.canSplit) });

export const rtpCases: RtpCase[] = [
  // 16M-round runs: six decks 99.59%, old table 99.64% (±0.08%).
  { label: '六副牌 · 基本策略（叫牌／停牌／加倍／分牌）', params: { decks: SHOE_DECKS }, policy, expected: 0.996, rounds: 600_000 },
  { label: '舊牌桌（一副牌、不能分牌）', params: {}, policy, expected: 0.996, rounds: 600_000 },
];
