// 21 點開卡 (blackjack). Rules as legacy (legacy/src/pages/Blackjack.tsx,
// README-DESIGN.md): one 52-card deck shuffled every round, the dealer checks
// for Blackjack right after the deal (a natural on either side ends the round)
// and stands on all 17s. Actions: hit / stand / double (first two cards only,
// one more card). No split, insurance or surrender.
// payoutMult (× base bet): lose 0 · push 1.00 · win 2.00 · Blackjack 2.50 ·
// both Blackjack 1.00. A doubled hand has stakeUnits 2: lose 0 · push 2.00 · win 4.00.
import type { Rng } from '../fair';
import { shuffle } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1, J = 11, Q = 12, K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

export type BlackjackParams = Record<string, never>;
export interface BlackjackAction { type: 'hit' | 'stand' | 'double' }

export type BlackjackResult =
  | 'blackjack' // player natural, 2.50
  | 'bothBlackjack' // push 1.00
  | 'dealerBlackjack' // lose
  | 'bust' // player over 21
  | 'dealerBust' // win
  | 'win'
  | 'push'
  | 'lose';

export interface BlackjackView {
  player: Card[];
  /** Active: the up card only. Done: the dealer's whole hand. */
  dealer: Card[];
  /** The dealer's second card is still face down (active rounds). */
  holeHidden: boolean;
  playerTotal: number;
  /** At least one ace still counts as 11. */
  playerSoft: boolean;
  /** Active: value of the up card. Done: the dealer's final total. */
  dealerTotal: number;
  dealerSoft: boolean;
  doubled: boolean;
  /** Double is allowed now (active round, first two cards). */
  canDouble: boolean;
  /** Set when done. */
  result: BlackjackResult | null;
  /** Set when done (× base bet). */
  payoutMult: number | null;
}

interface BlackjackState {
  /** Shuffled card codes (0–51). */
  deck: number[];
  /** Next card to deal. */
  pos: number;
  player: number[];
  dealer: number[];
  doubled: boolean;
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

const FULL_DECK: readonly number[] = Array.from({ length: 52 }, (_, i) => i);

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

/** Settle finished hands. Naturals only count on the first two cards. */
export function settleBlackjack(player: readonly Card[], dealer: readonly Card[], doubled: boolean): { result: BlackjackResult; payoutMult: number } {
  const units = doubled ? 2 : 1;
  const pNat = !doubled && isNatural(player);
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

function deal(s: BlackjackState): number {
  if (s.pos >= s.deck.length) bad('牌已經發完了。');
  return s.deck[s.pos++];
}

function makeView(s: BlackjackState): BlackjackView {
  const player = s.player.map(cardOf);
  const fullDealer = s.dealer.map(cardOf);
  const dealer = s.done ? fullDealer : fullDealer.slice(0, 1);
  const p = handTotal(player);
  const d = handTotal(dealer);
  const settled = s.done ? settleBlackjack(player, fullDealer, s.doubled) : null;
  return {
    player,
    dealer,
    holeHidden: !s.done,
    playerTotal: p.total,
    playerSoft: p.soft,
    dealerTotal: d.total,
    dealerSoft: d.soft,
    doubled: s.doubled,
    canDouble: !s.done && !s.doubled && s.player.length === 2,
    result: settled ? settled.result : null,
    payoutMult: settled ? settled.payoutMult : null,
  };
}

function toStep(s: BlackjackState): Step<BlackjackState, BlackjackView> {
  const view = makeView(s);
  const units = s.doubled ? 2 : 1;
  if (!s.done) return { state: s, view, stakeUnits: units, done: false };
  const player = s.player.map(cardOf);
  const dealer = s.dealer.map(cardOf);
  return {
    state: s,
    view,
    stakeUnits: units,
    done: true,
    outcome: { payoutMult: view.payoutMult ?? 0, summary: summaryFor(view.result ?? 'lose', player, dealer, s.doubled) },
  };
}

/** Dealer draws to 17 or more (stands on soft 17), then the round is over. */
function dealerPlays(s: BlackjackState): void {
  while (handTotal(s.dealer.map(cardOf)).total < 17) s.dealer.push(deal(s));
  s.done = true;
}

function parseParams(raw: unknown): BlackjackParams {
  if (raw !== undefined && raw !== null && typeof raw !== 'object') bad('這一局的設定不正確。');
  return {};
}

function parseAction(raw: unknown): BlackjackAction {
  const type = raw && typeof raw === 'object' ? (raw as { type?: unknown }).type : undefined;
  if (type === 'hit' || type === 'stand' || type === 'double') return { type };
  return bad('請選擇叫牌、停牌或加倍。');
}

function start(rng: Rng): Step<BlackjackState, BlackjackView> {
  const deck = shuffle(rng, FULL_DECK);
  // Deal order: player, dealer (up), player, dealer (hole).
  const s: BlackjackState = { deck, pos: 4, player: [deck[0], deck[2]], dealer: [deck[1], deck[3]], doubled: false, done: false };
  // The dealer checks for Blackjack at once: any natural ends the round.
  if (isNatural(s.player.map(cardOf)) || isNatural(s.dealer.map(cardOf))) s.done = true;
  return toStep(s);
}

function act(_rng: Rng, prev: BlackjackState, action: BlackjackAction): Step<BlackjackState, BlackjackView> {
  if (prev.done) bad('這一局已經結束。');
  const s: BlackjackState = { ...prev, player: prev.player.slice(), dealer: prev.dealer.slice() };
  if (action.type === 'double') {
    if (s.doubled || s.player.length !== 2) bad('只有拿到頭兩張牌時可以加倍。');
    s.doubled = true;
    s.player.push(deal(s));
    if (handTotal(s.player.map(cardOf)).total > 21) s.done = true;
    else dealerPlays(s);
    return toStep(s);
  }
  if (action.type === 'hit') {
    s.player.push(deal(s));
    const t = handTotal(s.player.map(cardOf)).total;
    if (t > 21) s.done = true; // bust: the dealer just turns the hole card
    else if (t === 21) dealerPlays(s); // 21 stands automatically
    return toStep(s);
  }
  dealerPlays(s);
  return toStep(s);
}

export const engine: GameEngine<BlackjackParams, BlackjackState, BlackjackAction, BlackjackView> = {
  id: 'blackjack',
  parseParams,
  parseAction,
  start,
  act,
  maxPayoutMult: () => 4,
};

/** Basic strategy for this rule set (no split; double on any first two cards),
 *  as used for the documented RTP (legacy/simulate-rtp.ts). */
export function basicStrategy(player: readonly Card[], up: Card, canDouble: boolean): BlackjackAction['type'] {
  const { total, soft } = handTotal(player);
  const d = up.rank === 1 ? 11 : Math.min(up.rank, 10);
  if (soft) {
    if (total >= 19) return 'stand';
    if (total === 18) {
      if (canDouble && d >= 3 && d <= 6) return 'double';
      return d <= 8 ? 'stand' : 'hit';
    }
    if (total === 17) return canDouble && d >= 3 && d <= 6 ? 'double' : 'hit';
    if (total >= 15) return canDouble && d >= 4 && d <= 6 ? 'double' : 'hit';
    return canDouble && d >= 5 && d <= 6 ? 'double' : 'hit';
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return d <= 6 ? 'stand' : 'hit';
  if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  if (total === 11) return canDouble && d <= 10 ? 'double' : 'hit';
  if (total === 10) return canDouble && d <= 9 ? 'double' : 'hit';
  if (total === 9) return canDouble && d >= 3 && d <= 6 ? 'double' : 'hit';
  return 'hit';
}

export const rtpCases: RtpCase[] = [
  {
    label: '基本策略（叫牌／停牌／加倍）',
    params: {},
    policy: (view: BlackjackView) => ({ type: basicStrategy(view.player, view.dealer[0], view.canDouble) }),
    expected: 0.995,
    rounds: 600_000,
  },
];
