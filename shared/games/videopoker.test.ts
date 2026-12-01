import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { replay } from '../engine';
import type { Card, VideoPokerHandId } from './videopoker';
import { cardOf, drawHand, engine, evaluateHand, handPayout, referenceHold, rtpCases, VIDEO_POKER_PAYTABLE } from './videopoker';

function fastRng(seed: number): Rng {
  let s = seed >>> 0;
  let cursor = 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    cursor++;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n), get cursor() { return cursor; } };
}

const C = (rank: number, suit = 0): Card => ({ rank, suit });
const id = (cards: Card[]): VideoPokerHandId => evaluateHand(cards).id;

// ---- exact optimal-strategy solver (inclusion–exclusion over all 5-card subsets) ----
// Category index: 0 none, 1 jacks, 2 two pair, 3 trips, 4 straight, 5 flush, 6 full house, 7 quads, 8 straight flush, 9 royal.
const CAT_IDS: VideoPokerHandId[] = ['none', 'jacks', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush', 'royal'];
const RANK = Int32Array.from({ length: 52 }, (_, c) => (c % 13) + 1);
const SUIT = Int32Array.from({ length: 52 }, (_, c) => Math.floor(c / 13));
const cnt = new Int32Array(14);
function fastCategory(h: Int32Array): number {
  cnt.fill(0);
  let flush = true;
  for (let i = 0; i < 5; i++) {
    cnt[RANK[h[i]]]++;
    if (SUIT[h[i]] !== SUIT[h[0]]) flush = false;
  }
  let pairs = 0, trips = 0, quads = 0, distinct = 0, minR = 99, maxR = 0, pairRank = 0;
  for (let r = 1; r <= 13; r++) {
    const n = cnt[r];
    if (!n) continue;
    distinct++;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (n === 2) { pairs++; pairRank = r; } else if (n === 3) trips++; else if (n === 4) quads++;
  }
  const broadway = distinct === 5 && cnt[1] === 1 && cnt[10] === 1 && cnt[11] === 1 && cnt[12] === 1 && cnt[13] === 1;
  const straight = distinct === 5 && (maxR - minR === 4 || broadway);
  if (straight && flush) return broadway ? 9 : 8;
  if (quads) return 7;
  if (trips && pairs) return 6;
  if (flush) return 5;
  if (straight) return 4;
  if (trips) return 3;
  if (pairs === 2) return 2;
  if (pairs === 1 && (pairRank === 1 || pairRank >= 11)) return 1;
  return 0;
}

/** Exact RTP per pay table for perfect play, plus (optionally) for a fixed hold policy on the first table. */
function solveOptimal(tables: number[][], policy?: (cards: Card[]) => boolean[]): { rtp: number[]; policyRtp: number; catCount: number[]; mismatches: number } {
  const B: number[][] = Array.from({ length: 53 }, () => [0, 0, 0, 0, 0, 0]);
  for (let n = 0; n <= 52; n++) {
    B[n][0] = 1;
    for (let k = 1; k <= 5; k++) B[n][k] = n === 0 ? 0 : B[n - 1][k - 1] + B[n - 1][k];
  }
  const OFF = [0];
  for (let k = 1; k <= 6; k++) OFF[k] = OFF[k - 1] + B[52][k - 1];
  const POP = Int32Array.from({ length: 32 }, (_, m) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1) + ((m >> 4) & 1));
  const sums = tables.map(() => new Float64Array(OFF[6]));
  const catCount = new Array(10).fill(0);
  const h = new Int32Array(5);
  const idx32 = new Int32Array(32);
  const subsetIdx = () => {
    for (let u = 0; u < 32; u++) {
      let r = 0, k = 0;
      for (let i = 0; i < 5; i++) if (u & (1 << i)) { k++; r += B[h[i]][k]; }
      idx32[u] = OFF[k] + r;
    }
  };
  // Sum of payouts of every 5-card hand, added to each of its 32 subsets.
  let mismatches = 0;
  let n = 0;
  for (let a = 0; a < 48; a++) for (let b = a + 1; b < 49; b++) for (let c = b + 1; c < 50; c++) for (let d = c + 1; d < 51; d++) for (let e = d + 1; e < 52; e++) {
    h[0] = a; h[1] = b; h[2] = c; h[3] = d; h[4] = e;
    const cat = fastCategory(h);
    catCount[cat]++;
    // cross-check the engine's evaluator on every 7th hand
    if (n++ % 7 === 0 && id([cardOf(a), cardOf(b), cardOf(c), cardOf(d), cardOf(e)]) !== CAT_IDS[cat]) mismatches++;
    if (!cat) continue;
    subsetIdx();
    for (let t = 0; t < tables.length; t++) {
      const p = tables[t][cat];
      const s = sums[t];
      for (let u = 0; u < 32; u++) s[idx32[u]] += p;
    }
  }
  // Group hands that are the same up to a suit permutation.
  const classes = new Map<number, number>();
  const masks = new Int32Array(4), map = new Int32Array(4), ord = new Int32Array(4), cs = new Int32Array(5);
  for (let a = 0; a < 48; a++) for (let b = a + 1; b < 49; b++) for (let c = b + 1; c < 50; c++) for (let d = c + 1; d < 51; d++) for (let e = d + 1; e < 52; e++) {
    masks.fill(0);
    for (const x of [a, b, c, d, e]) masks[SUIT[x]] |= 1 << RANK[x];
    for (let i = 0; i < 4; i++) {
      let j = i;
      ord[j] = i;
      while (j > 0 && masks[ord[j - 1]] < masks[ord[j]]) { const t = ord[j]; ord[j] = ord[j - 1]; ord[j - 1] = t; j--; }
    }
    for (let i = 0; i < 4; i++) map[ord[i]] = i;
    [a, b, c, d, e].forEach((x, i) => (cs[i] = map[SUIT[x]] * 13 + RANK[x] - 1));
    cs.sort();
    const key = (((cs[0] * 64 + cs[1]) * 64 + cs[2]) * 64 + cs[3]) * 64 + cs[4];
    classes.set(key, (classes.get(key) ?? 0) + 1);
  }
  // Best hold per hand: EV(hold m) = Σ over s ⊆ discards (−1)^|s| · sum[m ∪ s] / C(47, 5 − |m|).
  const totals = tables.map(() => 0);
  let policyTotal = 0;
  const DEN = [0, 1, 2, 3, 4, 5].map((k) => B[47][5 - k]);
  const holdEv = (s: Float64Array, m: number) => {
    const free = 31 & ~m;
    let v = 0;
    for (let sub = free; ; sub = (sub - 1) & free) {
      const x = s[idx32[m | sub]];
      v += POP[sub] & 1 ? -x : x;
      if (sub === 0) break;
    }
    return v / DEN[POP[m]];
  };
  for (const [key, w] of classes) {
    let k5 = key;
    for (let i = 4; i >= 0; i--) { h[i] = k5 % 64; k5 = Math.floor(k5 / 64); }
    subsetIdx();
    for (let t = 0; t < tables.length; t++) {
      let best = 0;
      for (let m = 0; m < 32; m++) best = Math.max(best, holdEv(sums[t], m));
      totals[t] += w * best;
    }
    if (policy) {
      const hold = policy([h[0], h[1], h[2], h[3], h[4]].map(cardOf));
      const m = hold.reduce((acc, keep, i) => (keep ? acc | (1 << i) : acc), 0);
      policyTotal += w * holdEv(sums[0], m);
    }
  }
  return { rtp: totals.map((x) => x / B[52][5]), policyRtp: policyTotal / B[52][5], catCount, mismatches };
}

describe('video poker engine', () => {
  it('is deterministic for the same seeds and hold', () => {
    const seeds = { serverSeed: 'vp', clientSeed: 'c', nonce: 4 };
    const hold = { type: 'draw', hold: [true, false, true, false, false] };
    const a = replay(engine, seeds, {}, [hold]);
    const b = replay(engine, seeds, {}, [hold]);
    expect(a.view).toEqual(b.view);
    expect(a.done).toBe(true);
  });

  it('validates the draw action', () => {
    expect(() => engine.parseAction!({ type: 'draw', hold: [true, true] })).toThrow();
    expect(() => engine.parseAction!({ type: 'draw', hold: [1, 0, 0, 0, 0] })).toThrow();
    expect(() => engine.parseAction!({ type: 'hold' })).toThrow();
    expect(engine.parseAction!({ type: 'draw', hold: [false, false, false, false, true] })).toEqual({ type: 'draw', hold: [false, false, false, false, true] });
    const s = engine.start(createRng('vp', 'v', 0), {});
    const done = engine.act!(createRng('vp', 'v', 0), s.state, { type: 'draw', hold: [true, true, true, true, true] });
    expect(() => engine.act!(createRng('vp', 'v', 0), done.state, { type: 'draw', hold: [true, true, true, true, true] })).toThrow();
  });

  it('ranks hands with the 9/6 pay table', () => {
    expect(id([C(1), C(13), C(12), C(11), C(10)])).toBe('royal');
    expect(id([C(9, 2), C(13, 2), C(12, 2), C(11, 2), C(10, 2)])).toBe('straightFlush');
    expect(id([C(1, 1), C(2, 1), C(3, 1), C(4, 1), C(5, 1)])).toBe('straightFlush');
    expect(id([C(1), C(2, 1), C(3), C(4), C(5)])).toBe('straight');
    expect(id([C(1), C(13, 1), C(12), C(11), C(10)])).toBe('straight');
    expect(id([C(13), C(1, 1), C(2), C(3), C(4)])).toBe('none'); // no wrap-around
    expect(id([C(7), C(7, 1), C(7, 2), C(7, 3), C(2)])).toBe('quads');
    expect(id([C(7), C(7, 1), C(7, 2), C(2, 3), C(2)])).toBe('fullHouse');
    expect(id([C(2), C(9), C(4), C(11), C(13)])).toBe('flush');
    expect(id([C(7), C(7, 1), C(7, 2), C(3, 3), C(2)])).toBe('trips');
    expect(id([C(7), C(7, 1), C(3, 2), C(3, 3), C(2)])).toBe('twoPair');
    expect(id([C(11), C(11, 1), C(3, 2), C(5, 3), C(2)])).toBe('jacks');
    expect(id([C(1), C(1, 1), C(3, 2), C(5, 3), C(2)])).toBe('jacks');
    expect(id([C(10), C(10, 1), C(3, 2), C(5, 3), C(2)])).toBe('none');
    expect(VIDEO_POKER_PAYTABLE.map((r) => r.mult)).toEqual([800, 50, 25, 9, 6, 4, 3, 2, 1]);
    expect(handPayout('none')).toBe(0);
    expect(evaluateHand([C(11), C(11, 1), C(3, 2), C(5, 3), C(2)]).scoring).toEqual([true, true, false, false, false]);
  });

  it('replaces only the cards you do not keep, in order, and hides the replacements', () => {
    for (let n = 0; n < 200; n++) {
      const rng = createRng('vp-hidden', 'c', n);
      const s = engine.start(rng, {});
      const st = s.state as unknown as { cards: number[] };
      expect(s.done).toBe(false);
      expect(s.view.hand).toEqual(st.cards.slice(0, 5).map(cardOf));
      const shown = JSON.stringify(s.view);
      for (const c of st.cards.slice(5).map(cardOf)) expect(shown).not.toContain(`{"rank":${c.rank},"suit":${c.suit}}`);
      expect(s.view.held).toBeNull();
      expect(s.view.payoutMult).toBeNull();
      expect(new Set(st.cards).size).toBe(10);
      const hold = [n % 2 === 0, n % 3 === 0, false, true, n % 5 === 0];
      const d = engine.act!(rng, s.state, { type: 'draw', hold });
      const expected = drawHand(st.cards, hold).map(cardOf);
      expect(d.view.hand).toEqual(expected);
      hold.forEach((h, i) => { if (h) expect(d.view.hand[i]).toEqual(s.view.hand[i]); });
      expect(d.view.held).toEqual(hold);
      expect(d.outcome!.payoutMult).toBe(handPayout(evaluateHand(expected).id));
    }
  });

  it('cannot beat the house with perfect play (exact optimal strategy)', () => {
    const table = [0, 1, 2, 3, 4, 6, 9, 25, 50, 800];
    CAT_IDS.forEach((cid, i) => expect(handPayout(cid)).toBe(table[i]));
    // The engine's table (royal 800x) must give the textbook 9/6 figure 99.5439%;
    // the legacy table (royal 250x) is solved too, for the record.
    const { rtp, policyRtp, catCount, mismatches } = solveOptimal([table, [...table.slice(0, 9), 250]], referenceHold);
    console.log(`video poker exact RTP: optimal ${rtp[0].toFixed(6)} · reference strategy ${policyRtp.toFixed(6)} · legacy royal 250x optimal ${rtp[1].toFixed(6)}`);
    expect(catCount).toEqual([2062860, 337920, 123552, 54912, 10200, 5108, 3744, 624, 36, 4]);
    expect(mismatches).toBe(0);
    expect(rtp[0]).toBeCloseTo(0.995439, 5);
    expect(rtp[0]).toBeLessThan(1);
    expect(rtp[1]).toBeCloseTo(0.983735, 5);
    // The RTP-check strategy is exact too, and below perfect play.
    expect(policyRtp).toBeLessThan(rtp[0]);
    expect(rtpCases[0].expected).toBeCloseTo(policyRtp, 4);
  }, 60_000);

  it('plays the reference strategy end to end (smoke check)', () => {
    // Royal 800x makes the sample mean noisy (≈ ±0.011 at 1σ for 150k hands); the exact
    // value is checked above, this only checks the engine flow is in the right range.
    const rng = fastRng(2026);
    let paid = 0;
    const N = 150_000;
    for (let i = 0; i < N; i++) {
      const s = engine.start(rng, {});
      const d = engine.act!(rng, s.state, engine.parseAction!(rtpCases[0].policy!(s.view, 0)));
      paid += d.outcome!.payoutMult;
    }
    console.log(`video poker reference strategy, simulated: ${(paid / N).toFixed(4)}`);
    expect(Math.abs(paid / N - rtpCases[0].expected!)).toBeLessThan(0.05);
  }, 60_000);
});
