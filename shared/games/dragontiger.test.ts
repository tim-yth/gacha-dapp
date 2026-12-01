import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import { replay } from '../engine';
import type { Card, DragonTigerSide } from './dragontiger';
import { cardOf, dragonTigerPayout, dragonTigerWinner, engine, rtpCases } from './dragontiger';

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

/** Rng that makes a one-deck shoe deal these codes in order. */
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
const SIDES: DragonTigerSide[] = ['dragon', 'tiger', 'tie'];

describe('dragon tiger engine', () => {
  it('is deterministic and validates the side', () => {
    const seeds = { serverSeed: 'dt', clientSeed: 'c', nonce: 5 };
    expect(replay(engine, seeds, { side: 'tie' }).view).toEqual(replay(engine, seeds, { side: 'tie' }).view);
    expect(() => engine.parseParams({ side: 'player' })).toThrow();
    expect(() => engine.parseParams(undefined)).toThrow();
    expect(engine.maxPayoutMult({ side: 'tie' })).toBe(16.83);
  });

  it('deals two different cards from one deck', () => {
    for (let n = 0; n < 300; n++) {
      const v = engine.start(createRng('dt-deck', 'c', n), { side: 'dragon' }).view;
      expect(v.dragon.rank * 4 + v.dragon.suit).not.toBe(v.tiger.rank * 4 + v.tiger.suit);
    }
  });

  it('pays dragon/tiger 1.98, tie 16.83 and pushes dragon/tiger on a tie', () => {
    const d = engine.start(shoeRng([code(13), code(1)]), { side: 'dragon' });
    expect(d.view.winner).toBe('dragon');
    expect(d.outcome!.payoutMult).toBe(1.98);
    expect(d.outcome!.summary).toBe('龍 K · 虎 A · 押龍');
    const t = engine.start(shoeRng([code(7), code(7, 2)]), { side: 'tiger' });
    expect(t.view.winner).toBe('tie');
    expect(t.outcome!.payoutMult).toBe(1);
    const tie = engine.start(shoeRng([code(7), code(7, 2)]), { side: 'tie' });
    expect(tie.outcome!.payoutMult).toBe(16.83);
    expect(dragonTigerPayout('tie', 'dragon')).toBe(0);
    expect(dragonTigerPayout('tiger', 'dragon')).toBe(0);
  });

  it('keeps every bet below 1 (exact over all 52 × 51 deals)', () => {
    const ev: Record<DragonTigerSide, number> = { dragon: 0, tiger: 0, tie: 0 };
    for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) {
      if (a === b) continue;
      const w = dragonTigerWinner(cardOf(a) as Card, cardOf(b) as Card);
      for (const s of SIDES) ev[s] += dragonTigerPayout(s, w) / (52 * 51);
    }
    console.log(`dragon tiger exact: dragon ${ev.dragon.toFixed(5)} tiger ${ev.tiger.toFixed(5)} tie ${ev.tie.toFixed(5)}`);
    expect(ev.dragon).toBeCloseTo(50.52 / 51, 10);
    expect(ev.tie).toBeCloseTo(0.99, 10);
    for (const s of SIDES) expect(ev[s]).toBeLessThan(1);
    for (const c of rtpCases) expect(c.expected).toBeCloseTo(ev[(c.params as { side: DragonTigerSide }).side], 3);
  });
});
