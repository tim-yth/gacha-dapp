import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { replay } from '../engine';
import type { BlackjackView, Card } from './blackjack';
import { basicStrategy, cardOf, engine, handTotal, settleBlackjack, SHOE_DECKS } from './blackjack';

// mulberry32: fast seeded rng for long simulations.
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

/** Rng whose int() calls return scripted values. */
function scripted(ints: number[]): Rng {
  let i = 0;
  return {
    next: () => (ints[i++] ?? 0) / 1e9,
    int: (n) => {
      const v = ints[i++] ?? 0;
      if (v >= n) throw new Error(`scripted ${v} >= ${n}`);
      return v;
    },
    get cursor() { return i; },
  };
}

const code = (rank: number, suit = 0) => suit * 13 + rank - 1;
const C = (rank: number, suit = 0): Card => ({ rank, suit });

/** Rng that makes fair.shuffle produce a deck of `size` cards starting with `top` (rest in code order). */
function deckRng(top: number[], size = 52): Rng {
  const target = top.concat(Array.from({ length: size }, (_, i) => i).filter((c) => !top.includes(c)));
  const a = Array.from({ length: size }, (_, i) => i);
  const ints: number[] = [];
  for (let i = size - 1; i > 0; i--) {
    const j = a.indexOf(target[i]);
    ints.push(j);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return scripted(ints);
}

/** Old table (one deck, no params). Deck order: player 1, dealer up, player 2, dealer hole, then the rest. */
function startWith(p1: number, up: number, p2: number, hole: number, ...rest: number[]) {
  return engine.start(deckRng([p1, up, p2, hole, ...rest]), engine.parseParams({}));
}

/** Six-deck shoe, same deal order. Codes 52 × k + c are the k-th copy of card c. */
function shoeWith(p1: number, up: number, p2: number, hole: number, ...rest: number[]) {
  return engine.start(deckRng([p1, up, p2, hole, ...rest], 52 * SHOE_DECKS), engine.parseParams({ decks: SHOE_DECKS }));
}

const SHOE = { decks: SHOE_DECKS };
const copy = (k: number, c: number) => 52 * k + c;
const rng0 = createRng('unused', 'unused', 0);
const act = (s: ReturnType<typeof shoeWith>, type: string) => engine.act!(rng0, s.state, engine.parseAction!({ type }));

describe('blackjack engine (old table: one deck, no split)', () => {
  it('is deterministic for the same seeds, params and actions', () => {
    const seeds = { serverSeed: 'srv-1', clientSeed: 'cli', nonce: 3 };
    const a = replay(engine, seeds, {}, [{ type: 'hit' }, { type: 'stand' }]);
    const b = replay(engine, seeds, {}, [{ type: 'hit' }, { type: 'stand' }]);
    expect(a.view).toEqual(b.view);
    expect(a.outcome).toEqual(b.outcome);
    const c = replay(engine, { ...seeds, nonce: 4 }, {});
    expect(c.view).not.toEqual(replay(engine, seeds, {}).view);
  });

  it('validates params and actions', () => {
    expect(engine.parseParams(undefined)).toEqual({ decks: 1 });
    expect(engine.parseParams({})).toEqual({ decks: 1 });
    expect(engine.parseParams({ decks: 6 })).toEqual({ decks: 6 });
    expect(() => engine.parseParams({ decks: 2 })).toThrow();
    expect(() => engine.parseParams({ decks: '6' })).toThrow();
    expect(() => engine.parseParams(5)).toThrow();
    expect(engine.parseAction!({ type: 'hit' })).toEqual({ type: 'hit' });
    expect(engine.parseAction!({ type: 'split' })).toEqual({ type: 'split' });
    expect(() => engine.parseAction!({ type: 'surrender' })).toThrow();
    expect(() => engine.parseAction!(null)).toThrow();
    expect(engine.maxPayoutMult({ decks: 1 })).toBe(4);
    expect(engine.maxPayoutMult({ decks: 6 })).toBe(8);
    // the old table never splits
    const pair = startWith(code(8), code(9), code(8, 1), code(7));
    expect(pair.view.canSplit).toBe(false);
    expect(() => engine.act!(createRng('x', 'y', 0), pair.state, { type: 'split' })).toThrow();
    // double only on the first two cards
    const s = startWith(code(5), code(9), code(3), code(7), code(2), code(4, 1));
    expect(s.done).toBe(false);
    const hit = engine.act!(createRng('x', 'y', 0), s.state, { type: 'hit' });
    expect(hit.view.canDouble).toBe(false);
    expect(() => engine.act!(createRng('x', 'y', 0), hit.state, { type: 'double' })).toThrow();
    // no actions after the round is over
    const done = engine.act!(createRng('x', 'y', 0), hit.state, { type: 'stand' });
    expect(done.done).toBe(true);
    expect(() => engine.act!(createRng('x', 'y', 0), done.state, { type: 'hit' })).toThrow();
  });

  it('settles with the documented payout table', () => {
    const bj = [C(1), C(13)];
    expect(settleBlackjack(bj, [C(10), C(8)], false)).toEqual({ result: 'blackjack', payoutMult: 2.5 });
    expect(settleBlackjack(bj, [C(1, 1), C(12)], false)).toEqual({ result: 'bothBlackjack', payoutMult: 1 });
    expect(settleBlackjack([C(10), C(5), C(6)], [C(1), C(11)], false).payoutMult).toBe(0); // dealer natural beats a 21
    expect(settleBlackjack([C(10), C(5), C(9)], [C(10), C(7)], false)).toEqual({ result: 'bust', payoutMult: 0 });
    expect(settleBlackjack([C(10), C(8)], [C(10), C(6), C(9)], false)).toEqual({ result: 'dealerBust', payoutMult: 2 });
    expect(settleBlackjack([C(10), C(10)], [C(10), C(9)], false)).toEqual({ result: 'win', payoutMult: 2 });
    expect(settleBlackjack([C(10), C(9)], [C(10), C(9)], false)).toEqual({ result: 'push', payoutMult: 1 });
    expect(settleBlackjack([C(10), C(7)], [C(10), C(9)], false)).toEqual({ result: 'lose', payoutMult: 0 });
    // doubled hands: 3 cards, stake 2 units
    expect(settleBlackjack([C(5), C(6), C(10)], [C(10), C(9)], true)).toEqual({ result: 'win', payoutMult: 4 });
    expect(settleBlackjack([C(5), C(4), C(10)], [C(10), C(9)], true)).toEqual({ result: 'push', payoutMult: 2 });
    expect(settleBlackjack([C(5), C(4), C(2)], [C(10), C(9)], true)).toEqual({ result: 'lose', payoutMult: 0 });
    expect(settleBlackjack([C(5), C(6), C(10)], [C(10), C(6), C(10)], true)).toEqual({ result: 'dealerBust', payoutMult: 4 });
  });

  it('ends at once on naturals (dealer checks for Blackjack)', () => {
    const p = startWith(code(1), code(10), code(13), code(8));
    expect(p.done).toBe(true);
    expect(p.outcome!.payoutMult).toBe(2.5);
    expect(p.stakeUnits).toBe(1);
    expect(p.view.dealer).toHaveLength(2);
    const both = startWith(code(1), code(1, 1), code(13), code(12));
    expect(both.outcome!.payoutMult).toBe(1);
    const d = startWith(code(10), code(1), code(9), code(12));
    expect(d.done).toBe(true);
    expect(d.outcome!.payoutMult).toBe(0);
  });

  it('plays hit / stand / double through the engine', () => {
    const rng = createRng('unused', 'unused', 0);
    // 5 + 6 = 11, double gets a 10 → 21; dealer 10 + 7 = 17 stands → win 4.00 with stake 2
    let s = startWith(code(5), code(10), code(6), code(7), code(10, 1));
    expect(s.view.canDouble).toBe(true);
    s = engine.act!(rng, s.state, { type: 'double' });
    expect(s.done).toBe(true);
    expect(s.stakeUnits).toBe(2);
    expect(s.outcome!.payoutMult).toBe(4);
    expect(s.view.doubled).toBe(true);
    // double into a bust keeps stake 2 and pays 0, dealer does not draw
    s = startWith(code(10), code(10, 1), code(3), code(6), code(10, 2), code(5, 3));
    s = engine.act!(rng, s.state, { type: 'double' });
    expect(s.stakeUnits).toBe(2);
    expect(s.outcome!.payoutMult).toBe(0);
    expect(s.view.dealer).toHaveLength(2);
    // hit to exactly 21 stands automatically; dealer draws 16 → 26 busts
    s = startWith(code(9), code(10), code(2), code(6), code(10, 1), code(10, 2));
    s = engine.act!(rng, s.state, { type: 'hit' });
    expect(s.done).toBe(true);
    expect(s.view.playerTotal).toBe(21);
    expect(s.view.result).toBe('dealerBust');
    expect(s.outcome!.payoutMult).toBe(2);
    // dealer stands on soft 17 (A + 6)
    s = startWith(code(10), code(1), code(8), code(6));
    s = engine.act!(rng, s.state, { type: 'stand' });
    expect(s.view.dealer).toHaveLength(2);
    expect(s.view.dealerTotal).toBe(17);
    expect(s.outcome!.payoutMult).toBe(2);
    // push
    s = startWith(code(10), code(10, 1), code(8), code(8, 1));
    s = engine.act!(rng, s.state, { type: 'stand' });
    expect(s.outcome!.payoutMult).toBe(1);
    expect(s.outcome!.summary).toBe('莊家 18 · 你 18');
  });

  it('never shows the hole card or the next cards while active', () => {
    for (let n = 0; n < 400; n++) {
      const rng = createRng('hidden-check', 'c', n);
      let step = engine.start(rng, engine.parseParams({}));
      let guard = 0;
      while (!step.done && guard++ < 12) {
        const v = step.view as BlackjackView;
        const st = step.state as unknown as { deck: number[]; pos: number; dealer: number[] };
        expect(v.dealer).toHaveLength(1);
        expect(v.holeHidden).toBe(true);
        const shown = new Set([...v.player, ...v.dealer].map((c) => `${c.rank}/${c.suit}`));
        const hidden = [st.dealer[1], ...st.deck.slice(st.pos)].map(cardOf);
        for (const h of hidden) expect(shown.has(`${h.rank}/${h.suit}`)).toBe(false);
        expect(JSON.stringify(v)).not.toMatch(/deck|pos/);
        const a = basicStrategy(v.player, v.dealer[0], v.canDouble);
        step = engine.act!(rng, step.state, { type: a === 'double' && n % 2 ? 'hit' : a });
      }
      expect(step.done).toBe(true);
      expect(step.view.holeHidden).toBe(false);
      expect(step.view.dealer.length).toBeGreaterThanOrEqual(2);
    }
  }, 30_000);

  it('computes soft and hard totals', () => {
    expect(handTotal([C(1), C(6)])).toEqual({ total: 17, soft: true });
    expect(handTotal([C(1), C(6), C(10)])).toEqual({ total: 17, soft: false });
    expect(handTotal([C(1), C(1), C(9)])).toEqual({ total: 21, soft: true });
    expect(handTotal([C(13), C(12), C(2)])).toEqual({ total: 22, soft: false });
  });

  it('basic strategy RTP stays below 1 (300k rounds)', { timeout: 240_000 }, () => {
    expect(simulateRtp({}, 20261201)).toBeLessThan(1);
  }, 30_000);
});

/** Basic strategy over 300k rounds; returns payout ÷ stake (what simulate.ts reports). */
function simulateRtp(params: unknown, seed: number): number {
  const rng = fastRng(seed);
  const parsed = engine.parseParams(params);
  let paid = 0;
  let staked = 0;
  let splits = 0;
  const N = 300_000;
  for (let i = 0; i < N; i++) {
    let step = engine.start(rng, parsed);
    while (!step.done) {
      const v = step.view;
      step = engine.act!(rng, step.state, { type: basicStrategy(v.player, v.dealer[0], v.canDouble, v.canSplit) });
    }
    paid += step.outcome!.payoutMult;
    staked += step.stakeUnits;
    if (step.view.split) splits++;
  }
  const perStake = paid / staked;
  console.log(`blackjack ${JSON.stringify(params)}: payout/base ${(paid / N).toFixed(4)} · payout/stake ${perStake.toFixed(4)} · splits ${(splits / N * 100).toFixed(2)}%`);
  expect(perStake).toBeGreaterThan(0.98);
  return perStake;
}

describe('blackjack engine (six-deck shoe, split)', () => {
  it('deals from six decks, so the same card can show up twice', () => {
    const s = shoeWith(copy(0, code(8)), code(6, 1), copy(3, code(8)), code(10, 2));
    expect((s.state as unknown as { deck: number[] }).deck).toHaveLength(312);
    expect(s.view.player).toEqual([C(8), C(8)]);
    expect(s.view.canSplit).toBe(true);
    expect(s.view.hands).toHaveLength(1);
    expect(s.view.split).toBe(false);
  });

  it('splits a pair into two hands played left to right', () => {
    // 8♠ 8♥ vs 6 (hole 10 → 16). Then: 3♠ to hand 1, double gets 10♣, 2♣ to hand 2, hit 9♦, dealer draws 10♥.
    let s = shoeWith(code(8), code(6, 1), code(8, 1), code(10, 2), code(3), code(10, 3), code(2, 3), code(9, 2), code(10, 1));
    s = act(s, 'split');
    expect(s.done).toBe(false);
    expect(s.stakeUnits).toBe(2);
    expect(s.view.split).toBe(true);
    expect(s.view.active).toBe(0);
    expect(s.view.hands.map((h) => h.cards)).toEqual([[C(8), C(3)], [C(8, 1)]]); // hand 2 waits for its card
    expect(s.view.player).toEqual([C(8), C(3)]);
    expect(s.view.canSplit).toBe(false);
    expect(s.view.canDouble).toBe(true); // double after split
    s = act(s, 'double');
    expect(s.done).toBe(false);
    expect(s.stakeUnits).toBe(3);
    expect(s.view.active).toBe(1);
    expect(s.view.hands[0]).toMatchObject({ total: 21, doubled: true, result: null });
    expect(s.view.hands[1].cards).toEqual([C(8, 1), C(2, 3)]);
    s = act(s, 'hit');
    expect(s.view.playerTotal).toBe(19);
    expect(s.view.canDouble).toBe(false);
    s = act(s, 'stand');
    expect(s.done).toBe(true);
    expect(s.view.dealerTotal).toBe(26);
    expect(s.view.hands.map((h) => [h.result, h.payoutMult])).toEqual([['dealerBust', 4], ['dealerBust', 2]]);
    expect(s.outcome!.payoutMult).toBe(6);
    expect(s.stakeUnits).toBe(3);
    expect(s.view.result).toBe('win');
    expect(s.outcome!.summary).toBe('分牌 · 莊家 26 爆牌 · 你 21（加倍）／19');
  });

  it('split aces take one card each and stand; 21 after a split is not Blackjack', () => {
    // A♠ A♥ vs 9 (hole 8 → 17). K♠ to hand 1, 7♥ to hand 2.
    let s = shoeWith(code(1), code(9, 3), code(1, 1), code(8, 2), code(13), code(7, 1));
    expect(s.view.canSplit).toBe(true);
    s = act(s, 'split');
    expect(s.done).toBe(true);
    expect(s.view.hands.map((h) => [h.total, h.result, h.payoutMult])).toEqual([[21, 'win', 2], [18, 'win', 2]]);
    expect(s.view.dealer).toHaveLength(2);
    expect(s.outcome!.payoutMult).toBe(4);
    expect(s.stakeUnits).toBe(2);
  });

  it('splits any two ten-value cards; the dealer does not draw when both hands bust', () => {
    // K♠ 10♥ vs 6 (hole 10 → 16). 6♠ to hand 1, hit 10♣ (bust), 5♥ to hand 2, hit 9♥ (bust).
    let s = shoeWith(code(13), code(6, 3), code(10, 1), code(10, 2), code(6), code(10, 3), code(5, 1), code(9, 1));
    expect(s.view.canSplit).toBe(true);
    s = act(s, 'split');
    s = act(s, 'hit');
    expect(s.view.hands[0].total).toBe(26);
    expect(s.view.active).toBe(1);
    s = act(s, 'hit');
    expect(s.done).toBe(true);
    expect(s.view.dealer).toHaveLength(2);
    expect(s.view.hands.map((h) => h.result)).toEqual(['bust', 'bust']);
    expect(s.outcome!.payoutMult).toBe(0);
    expect(s.view.result).toBe('lose');
    expect(s.outcome!.summary).toBe('分牌 · 莊家 16 · 你 26 爆牌／24 爆牌');
  });

  it('one hand winning and one losing is a push overall', () => {
    // 9♠ 9♥ vs 7 (hole 10 → 17). Q♠ to hand 1 (19), 7♥ to hand 2 (16), stand both.
    let s = shoeWith(code(9), code(7, 3), code(9, 1), code(10, 2), code(12), code(7, 1));
    s = act(s, 'split');
    s = act(s, 'stand');
    s = act(s, 'stand');
    expect(s.view.hands.map((h) => h.result)).toEqual(['win', 'lose']);
    expect(s.outcome!.payoutMult).toBe(2);
    expect(s.view.result).toBe('push');
  });

  it('a split hand dealt 21 stands by itself', () => {
    // 10♠ 10♥ vs 5 (hole 10 → 15). A♠ to hand 1 (21, stands), 9♥ to hand 2, stand; dealer draws 10♣ → 25.
    let s = shoeWith(code(10), code(5, 3), code(10, 1), code(10, 2), code(1), code(9, 1), code(10, 3));
    s = act(s, 'split');
    expect(s.view.active).toBe(1);
    expect(s.view.hands[0]).toMatchObject({ total: 21 });
    expect(s.view.hands[1].cards).toHaveLength(2);
    s = act(s, 'stand');
    expect(s.view.hands.map((h) => [h.result, h.payoutMult])).toEqual([['dealerBust', 2], ['dealerBust', 2]]);
  });

  it('allows one split per round, only on the first two cards of equal value', () => {
    // 8♠ 8♥ vs 6, split, hand 1 gets 8♦: no second split.
    let s = shoeWith(code(8), code(6, 3), code(8, 1), code(10, 2), code(8, 2), code(2));
    s = act(s, 'split');
    expect(s.view.hands[0].cards).toEqual([C(8), C(8, 2)]);
    expect(s.view.canSplit).toBe(false);
    expect(() => act(s, 'split')).toThrow('每局只能分牌一次');
    // no split after a hit
    let h = shoeWith(code(8), code(6, 3), code(8, 1), code(10, 2), code(2));
    h = act(h, 'hit');
    expect(h.view.canSplit).toBe(false);
    expect(() => act(h, 'split')).toThrow();
    // different values
    const d = shoeWith(code(8), code(6, 3), code(9, 1), code(10, 2));
    expect(d.view.canSplit).toBe(false);
    expect(() => act(d, 'split')).toThrow('只有頭兩張點數一樣時可以分牌');
  });

  it('never shows the hole card or undealt cards while active, split rounds included', () => {
    let splits = 0;
    for (let n = 0; n < 600; n++) {
      const rng = createRng('hidden-check-shoe', 'c', n);
      let step = engine.start(rng, engine.parseParams(SHOE));
      let guard = 0;
      while (!step.done && guard++ < 16) {
        const v = step.view as BlackjackView;
        const st = step.state as unknown as { hands: number[][]; dealer: number[] };
        expect(v.dealer).toEqual([cardOf(st.dealer[0])]);
        expect(v.holeHidden).toBe(true);
        expect(v.hands.map((h) => h.cards)).toEqual(st.hands.map((h) => h.map(cardOf)));
        expect(JSON.stringify(v)).not.toMatch(/deck|pos/);
        if (v.split) {
          splits++;
          if (v.active === 0) expect(v.hands[1].cards).toHaveLength(1);
        }
        const a = basicStrategy(v.player, v.dealer[0], v.canDouble, v.canSplit || n % 3 === 0);
        step = engine.act!(rng, step.state, { type: a === 'split' && !v.canSplit ? 'hit' : a });
      }
      expect(step.done).toBe(true);
      expect(step.view.holeHidden).toBe(false);
    }
    expect(splits).toBeGreaterThan(0);
  }, 30_000);

  it('continues rounds stored before split existed', () => {
    const fresh = startWith(code(10), code(10, 1), code(7), code(8, 1));
    const st = fresh.state as unknown as { deck: number[]; pos: number; hands: number[][]; dealer: number[] };
    const legacy = { deck: st.deck, pos: st.pos, player: st.hands[0], dealer: st.dealer, doubled: false, done: false };
    const done = engine.act!(rng0, legacy as never, { type: 'stand' });
    expect(done.done).toBe(true);
    expect(done.outcome).toEqual(engine.act!(rng0, fresh.state, { type: 'stand' }).outcome);
    expect(done.view.canSplit).toBe(false);
  });

  it('basic strategy RTP stays below 1 (300k rounds)', { timeout: 240_000 }, () => {
    expect(simulateRtp(SHOE, 20261211)).toBeLessThan(1);
  }, 60_000);
});
