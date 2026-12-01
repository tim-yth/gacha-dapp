import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { replay } from '../engine';
import { ANDAR_BAHAR_PAY, andarWinChance, dealAndarBahar, engine, rtpCases } from './andarbahar';
import type { Card } from './andarbahar';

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

function scripted(ints: number[]): Rng {
  let i = 0;
  return {
    next: () => 0,
    int: (n) => {
      const v = ints[i++] ?? 0;
      if (v >= n) throw new Error(`scripted ${v} >= ${n}`);
      return v;
    },
    get cursor() { return i; },
  };
}

function shoeRng(codes: number[]): Rng {
  const idx = Array.from({ length: 52 }, (_, i) => i);
  const ints: number[] = [];
  codes.forEach((c, pos) => {
    const j = idx.indexOf(c);
    ints.push(j - pos);
    [idx[pos], idx[j]] = [idx[j], idx[pos]];
  });
  return scripted(ints);
}

const code = (rank: number, suit = 0) => suit * 13 + rank - 1;

describe('andar bahar engine', () => {
  it('is deterministic and validates the side', () => {
    const seeds = { serverSeed: 'ab', clientSeed: 'c', nonce: 2 };
    expect(replay(engine, seeds, { side: 'andar' }).view).toEqual(replay(engine, seeds, { side: 'andar' }).view);
    expect(() => engine.parseParams({ side: 'tie' })).toThrow();
    expect(() => engine.parseParams('andar')).toThrow();
    expect(engine.maxPayoutMult({ side: 'bahar' })).toBe(2.04);
  });

  it('deals alternately from andar until the middle rank shows up', () => {
    // middle 7; andar 2, bahar 9, andar 7 → andar wins on the 3rd card
    const a = engine.start(shoeRng([code(7), code(2), code(9), code(7, 1)]), { side: 'andar' });
    expect(a.view.andar.map((c) => c.rank)).toEqual([2, 7]);
    expect(a.view.bahar.map((c) => c.rank)).toEqual([9]);
    expect(a.view.winner).toBe('andar');
    expect(a.view.dealt).toBe(3);
    expect(a.outcome!.payoutMult).toBe(1.93);
    // middle K; andar 3, bahar K → bahar wins; an andar bet loses
    const b = engine.start(shoeRng([code(13), code(3), code(13, 2)]), { side: 'andar' });
    expect(b.view.winner).toBe('bahar');
    expect(b.outcome!.payoutMult).toBe(0);
    const b2 = engine.start(shoeRng([code(13), code(3), code(13, 2)]), { side: 'bahar' });
    expect(b2.outcome!.payoutMult).toBe(2.04);
    expect(b2.outcome!.summary).toBe('中間牌 K · 第 2 張巴哈配對 · 押巴哈');
  });

  it('never deals a card twice and always finishes', () => {
    for (let n = 0; n < 300; n++) {
      const v = engine.start(createRng('ab-deck', 'c', n), { side: 'bahar' }).view;
      const all = [v.joker, ...v.andar, ...v.bahar].map((c) => c.rank * 4 + c.suit);
      expect(new Set(all).size).toBe(all.length);
      const last = (v.winner === 'andar' ? v.andar : v.bahar).at(-1) as Card;
      expect(last.rank).toBe(v.joker.rank);
      expect(v.andar.length - v.bahar.length).toBe(v.winner === 'andar' ? 1 : 0);
    }
    const seq = [5, 5, 5].map((r) => ({ rank: r, suit: 0 }));
    let i = 0;
    expect(dealAndarBahar({ rank: 5, suit: 1 }, () => seq[i++]).winner).toBe('andar');
  });

  it('matches the exact model: P(andar) = 51.50%, both bets below 1', () => {
    const p = andarWinChance();
    const evA = p * ANDAR_BAHAR_PAY.andar;
    const evB = (1 - p) * ANDAR_BAHAR_PAY.bahar;
    console.log(`andar bahar exact: P(andar) ${p.toFixed(6)} · EV andar ${evA.toFixed(5)} bahar ${evB.toFixed(5)}`);
    expect(p).toBeCloseTo(0.515, 3);
    expect(evA).toBeLessThan(1);
    expect(evB).toBeLessThan(1);
    expect(rtpCases[0].expected).toBeCloseTo(evA, 3);
    expect(rtpCases[1].expected).toBeCloseTo(evB, 3);
    // the engine agrees with the exact probability (200k rounds, ±0.35%)
    const rng = fastRng(4242);
    let andar = 0;
    const N = 200_000;
    for (let k = 0; k < N; k++) if (engine.start(rng, { side: 'andar' }).view.winner === 'andar') andar++;
    expect(Math.abs(andar / N - p)).toBeLessThan(0.0035);
  }, 30_000);
});
