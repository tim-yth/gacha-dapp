// 視訊撲克 (video poker), Jacks or Better 9/6 pay table as legacy. One 52-card
// deck: the first 10 cards are fixed at start — 5 dealt, 5 replacements (used
// in order for the cards the player throws away). Two steps: deal → draw.
// payoutMult: royal flush 800 · straight flush 50 · four of a kind 25 · full
// house 9 · flush 6 · straight 4 · three of a kind 3 · two pair 2 · pair of J or better 1.
// Royal 800x = the full-pay 9/6 table (max-coin royal); legacy paid 250x, which
// only returns 98.37% with perfect play. Lead decision 2026-12-01: 800x, so the
// documented 99.54% holds (exact optimal play 0.995439, videopoker.test.ts).
import type { Rng } from '../fair';
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';

/** Playing card: rank 1–13 (A = 1 … K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface Card { rank: number; suit: number }

export type VideoPokerParams = Record<string, never>;
export interface VideoPokerAction { type: 'draw'; hold: boolean[] }

export type VideoPokerHandId =
  | 'royal' | 'straightFlush' | 'quads' | 'fullHouse' | 'flush' | 'straight' | 'trips' | 'twoPair' | 'jacks' | 'none';

export const VIDEO_POKER_PAYTABLE: { id: Exclude<VideoPokerHandId, 'none'>; name: string; mult: number }[] = [
  { id: 'royal', name: '皇家同花順', mult: 800 },
  { id: 'straightFlush', name: '同花順', mult: 50 },
  { id: 'quads', name: '四條', mult: 25 },
  { id: 'fullHouse', name: '葫蘆', mult: 9 },
  { id: 'flush', name: '同花', mult: 6 },
  { id: 'straight', name: '順子', mult: 4 },
  { id: 'trips', name: '三條', mult: 3 },
  { id: 'twoPair', name: '兩對', mult: 2 },
  { id: 'jacks', name: '一對 J 以上', mult: 1 },
];

const PAY: Record<VideoPokerHandId, number> = {
  royal: 800, straightFlush: 50, quads: 25, fullHouse: 9, flush: 6, straight: 4, trips: 3, twoPair: 2, jacks: 1, none: 0,
};
const NAME: Record<VideoPokerHandId, string> = {
  royal: '皇家同花順', straightFlush: '同花順', quads: '四條', fullHouse: '葫蘆', flush: '同花',
  straight: '順子', trips: '三條', twoPair: '兩對', jacks: '一對 J 以上', none: '沒有牌型',
};

export interface VideoPokerView {
  /** Dealt hand while active; final hand when done. */
  hand: Card[];
  /** Done: the cards that were kept. */
  held: boolean[] | null;
  handId: VideoPokerHandId;
  handName: string;
  /** Cards that make the hand. */
  scoring: boolean[];
  /** Set when done. */
  payoutMult: number | null;
}

interface VideoPokerState {
  /** 10 card codes: 0–4 dealt, 5–9 replacements in order. */
  cards: number[];
  held: boolean[] | null;
  done: boolean;
}

export function cardOf(code: number): Card {
  return { rank: (code % 13) + 1, suit: Math.floor(code / 13) % 4 };
}

export function handPayout(id: VideoPokerHandId): number {
  return PAY[id];
}

export function handName(id: VideoPokerHandId): string {
  return NAME[id];
}

/** Evaluate a 5-card hand; `scoring` marks the cards that make it. */
export function evaluateHand(cards: readonly Card[]): { id: VideoPokerHandId; scoring: boolean[] } {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const sorted = cards.map((c) => c.rank).sort((a, b) => a - b);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const distinct = counts.size === 5;
  const broadway = distinct && sorted[0] === 1 && sorted[1] === 10;
  const straight = distinct && (sorted[4] - sorted[0] === 4 || broadway);
  const all = cards.map(() => true);
  if (straight && flush) return { id: broadway ? 'royal' : 'straightFlush', scoring: all };
  const groups = [...counts.values()].sort((a, b) => b - a);
  const inGroup = (n: number) => cards.map((c) => (counts.get(c.rank) ?? 0) >= n);
  if (groups[0] === 4) return { id: 'quads', scoring: cards.map((c) => counts.get(c.rank) === 4) };
  if (groups[0] === 3 && groups[1] === 2) return { id: 'fullHouse', scoring: all };
  if (flush) return { id: 'flush', scoring: all };
  if (straight) return { id: 'straight', scoring: all };
  if (groups[0] === 3) return { id: 'trips', scoring: cards.map((c) => counts.get(c.rank) === 3) };
  if (groups[0] === 2 && groups[1] === 2) return { id: 'twoPair', scoring: inGroup(2) };
  if (groups[0] === 2) {
    const pairRank = [...counts.entries()].find(([, n]) => n === 2)![0];
    if (pairRank === 1 || pairRank >= 11) return { id: 'jacks', scoring: inGroup(2) };
  }
  return { id: 'none', scoring: cards.map(() => false) };
}

/** Final hand after a draw: kept cards stay, the others are replaced in order. */
export function drawHand(cards10: readonly number[], hold: readonly boolean[]): number[] {
  let k = 5;
  return cards10.slice(0, 5).map((c, i) => (hold[i] ? c : cards10[k++]));
}

function makeView(s: VideoPokerState): VideoPokerView {
  const codes = s.done && s.held ? drawHand(s.cards, s.held) : s.cards.slice(0, 5);
  const hand = codes.map(cardOf);
  const ev = evaluateHand(hand);
  return {
    hand,
    held: s.done ? s.held : null,
    handId: ev.id,
    handName: NAME[ev.id],
    scoring: ev.scoring,
    payoutMult: s.done ? PAY[ev.id] : null,
  };
}

function parseParams(raw: unknown): VideoPokerParams {
  if (raw !== undefined && raw !== null && typeof raw !== 'object') bad('這一局的設定不正確。');
  return {};
}

function parseAction(raw: unknown): VideoPokerAction {
  const a = raw && typeof raw === 'object' ? (raw as { type?: unknown; hold?: unknown }) : null;
  if (!a || a.type !== 'draw') bad('請先選好要保留的牌，再按換牌。');
  const hold = a!.hold;
  if (!Array.isArray(hold) || hold.length !== 5 || !hold.every((h) => typeof h === 'boolean')) bad('請選擇要保留的牌。');
  return { type: 'draw', hold: (hold as boolean[]).slice() };
}

function start(rng: Rng): Step<VideoPokerState, VideoPokerView> {
  // Fix the 10 cards this round can use (partial Fisher–Yates over one deck).
  const idx = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 0; i < 10; i++) {
    const j = i + rng.int(52 - i);
    const t = idx[i];
    idx[i] = idx[j];
    idx[j] = t;
  }
  const s: VideoPokerState = { cards: idx.slice(0, 10), held: null, done: false };
  return { state: s, view: makeView(s), stakeUnits: 1, done: false };
}

function act(_rng: Rng, prev: VideoPokerState, action: VideoPokerAction): Step<VideoPokerState, VideoPokerView> {
  if (prev.done) bad('這一局已經結束。');
  const s: VideoPokerState = { cards: prev.cards.slice(), held: action.hold.slice(), done: true };
  const view = makeView(s);
  const kept = action.hold.filter(Boolean).length;
  const summary = `${view.handName} · 留 ${kept} 張`;
  return { state: s, view, stakeUnits: 1, done: true, outcome: { payoutMult: view.payoutMult ?? 0, summary } };
}

export const engine: GameEngine<VideoPokerParams, VideoPokerState, VideoPokerAction, VideoPokerView> = {
  id: 'videopoker',
  parseParams,
  parseAction,
  start,
  act,
  maxPayoutMult: () => 800,
};

// ---------- reference hold strategy (RTP checks) ----------

const isHigh = (r: number) => r === 1 || r >= 11;
/** Rank with ace high, for "lowest high card" choices. */
const hiRank = (r: number) => (r === 1 ? 14 : r);

function maskOf(cards: readonly Card[], pick: (c: Card, i: number) => boolean): boolean[] {
  return cards.map((c, i) => pick(c, i));
}

/** Indices of cards of one suit, grouped. */
function bySuit(cards: readonly Card[]): number[][] {
  const g: number[][] = [[], [], [], []];
  cards.forEach((c, i) => g[c.suit].push(i));
  return g;
}

/** n cards of one suit within a 5-rank window (ace low or high); returns the mask or null. */
function straightFlushDraw(cards: readonly Card[], n: number): boolean[] | null {
  for (const idx of bySuit(cards)) {
    if (idx.length < n) continue;
    for (let lo = 1; lo <= 10; lo++) {
      const inWin = idx.filter((i) => {
        const r = cards[i].rank;
        const rr = r === 1 && lo >= 10 ? 14 : r;
        return rr >= lo && rr <= lo + 4;
      });
      if (inWin.length >= n) {
        const keep = new Set(inWin.slice(0, n));
        return maskOf(cards, (_, i) => keep.has(i));
      }
    }
  }
  return null;
}

function royalDraw(cards: readonly Card[], n: number): boolean[] | null {
  for (const idx of bySuit(cards)) {
    const r = idx.filter((i) => cards[i].rank === 1 || cards[i].rank >= 10);
    if (r.length >= n) {
      const keep = new Set(r);
      return maskOf(cards, (_, i) => keep.has(i));
    }
  }
  return null;
}

/** Simple Jacks or Better strategy (standard priority list). */
export function referenceHold(cards: readonly Card[]): boolean[] {
  const ev = evaluateHand(cards);
  const all = cards.map(() => true);
  if (ev.id === 'royal' || ev.id === 'straightFlush' || ev.id === 'quads') return all;
  const r4 = royalDraw(cards, 4);
  if (r4) return r4;
  if (ev.id === 'fullHouse' || ev.id === 'flush' || ev.id === 'straight') return all;
  if (ev.id === 'trips') return ev.scoring;
  const sf4 = straightFlushDraw(cards, 4);
  if (sf4) return sf4;
  if (ev.id === 'twoPair' || ev.id === 'jacks') return ev.scoring;
  const r3 = royalDraw(cards, 3);
  if (r3) return r3;
  const flush4 = bySuit(cards).find((g) => g.length >= 4);
  if (flush4) return maskOf(cards, (_, i) => flush4.includes(i));
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const lowPair = [...counts.entries()].find(([, n]) => n === 2);
  if (lowPair) return maskOf(cards, (c) => c.rank === lowPair[0]);
  // 4 to an outside straight (2-3-4-5 … 10-J-Q-K); no pairs are left at this point
  for (let lo = 2; lo <= 10; lo++) {
    if ([0, 1, 2, 3].every((d) => counts.has(lo + d))) return maskOf(cards, (c) => c.rank >= lo && c.rank <= lo + 3);
  }
  const high = cards.map((c, i) => ({ c, i })).filter((x) => isHigh(x.c.rank));
  for (const a of high) for (const b of high) {
    if (a.i < b.i && a.c.suit === b.c.suit) return maskOf(cards, (_, i) => i === a.i || i === b.i);
  }
  const sf3 = straightFlushDraw(cards, 3);
  if (sf3) return sf3;
  if (high.length >= 2) {
    const two = high.sort((x, y) => hiRank(x.c.rank) - hiRank(y.c.rank)).slice(0, 2).map((x) => x.i);
    return maskOf(cards, (_, i) => two.includes(i));
  }
  const ten = cards.findIndex((c, i) => c.rank === 10 && cards.some((d, j) => j !== i && d.suit === c.suit && d.rank >= 11));
  if (ten >= 0) {
    const face = cards.findIndex((d, j) => j !== ten && d.suit === cards[ten].suit && d.rank >= 11);
    return maskOf(cards, (_, i) => i === ten || i === face);
  }
  if (high.length === 1) return maskOf(cards, (_, i) => i === high[0].i);
  return cards.map(() => false);
}

export const rtpCases: RtpCase[] = [
  {
    label: '簡易留牌策略',
    params: {},
    policy: (view: VideoPokerView) => ({ type: 'draw', hold: referenceHold(view.hand) }),
    // Exact optimal play for this pay table is 0.995439 (videopoker.test.ts); this simple strategy is a bit lower.
    expected: 0.9946,
    rounds: 400_000,
  },
];
