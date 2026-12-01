import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { replay } from '../engine';
import type { BlackjackView, Card } from './blackjack';
import { basicStrategy, cardOf, engine, handTotal, settleBlackjack } from './blackjack';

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

/** Rng that makes fair.shuffle produce a deck starting with `top` (rest in code order). */
function deckRng(top: number[]): Rng {
  const target = top.concat(Array.from({ length: 52 }, (_, i) => i).filter((c) => !top.includes(c)));
  const a = Array.from({ length: 52 }, (_, i) => i);
  const ints: number[] = [];
  for (let i = 51; i > 0; i--) {
    const j = a.indexOf(target[i]);
    ints.push(j);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return scripted(ints);
}

/** Deck order: player 1, dealer up, player 2, dealer hole, then the rest. */
function startWith(p1: number, up: number, p2: number, hole: number, ...rest: number[]) {
  return engine.start(deckRng([p1, up, p2, hole, ...rest]), {});
}

describe('blackjack engine', () => {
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
    expect(engine.parseParams(undefined)).toEqual({});
    expect(engine.parseParams({})).toEqual({});
    expect(() => engine.parseParams(5)).toThrow();
    expect(engine.parseAction!({ type: 'hit' })).toEqual({ type: 'hit' });
    expect(() => engine.parseAction!({ type: 'split' })).toThrow();
    expect(() => engine.parseAction!(null)).toThrow();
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
      let step = engine.start(rng, {});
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

  it('basic strategy RTP stays below 1 (300k rounds)', () => {
    const rng = fastRng(20261201);
    let paid = 0;
    let staked = 0;
    let doubles = 0;
    const N = 300_000;
    for (let i = 0; i < N; i++) {
      let step = engine.start(rng, {});
      while (!step.done) {
        const v = step.view;
        step = engine.act!(rng, step.state, { type: basicStrategy(v.player, v.dealer[0], v.canDouble) });
      }
      paid += step.outcome!.payoutMult;
      staked += step.stakeUnits;
      if (step.stakeUnits === 2) doubles++;
    }
    const perBase = paid / N; // what simulate.ts measures (payout ÷ base bet)
    const perStake = paid / staked;
    console.log(`blackjack basic strategy: payout/base ${perBase.toFixed(4)} · payout/stake ${perStake.toFixed(4)} · doubles ${(doubles / N * 100).toFixed(2)}%`);
    expect(perStake).toBeLessThan(1);
    expect(perStake).toBeGreaterThan(0.98);
  }, 30_000);
});
