import { describe, expect, it } from 'vitest';
import type { Rng } from '../fair';
import { replay } from '../engine';
import type { BaccaratSide, Card } from './baccarat';
import { BACCARAT_PAY, baccaratPayout, baccaratPoints, bankerDraws, engine, playCoup, rtpCases } from './baccarat';

/** Rng whose int() calls return scripted values. */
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

/** Rng that makes the 8-deck shoe deal these card codes in order. */
function shoeRng(codes: number[]): Rng {
  const size = 416;
  const idx = Array.from({ length: size }, (_, i) => i);
  const ints: number[] = [];
  codes.forEach((c, pos) => {
    let j = pos;
    while (idx[j] % 52 !== c) j++;
    ints.push(j - pos);
    [idx[pos], idx[j]] = [idx[j], idx[pos]];
  });
  return scripted(ints);
}

const code = (rank: number, suit = 0) => suit * 13 + rank - 1;
const C = (rank: number, suit = 0): Card => ({ rank, suit });

describe('baccarat engine', () => {
  it('is deterministic and validates the side', () => {
    const seeds = { serverSeed: 's', clientSeed: 'c', nonce: 11 };
    expect(replay(engine, seeds, { side: 'banker' }).view).toEqual(replay(engine, seeds, { side: 'banker' }).view);
    expect(engine.parseParams({ side: 'tie' })).toEqual({ side: 'tie' });
    expect(() => engine.parseParams({ side: 'dragon' })).toThrow();
    expect(() => engine.parseParams({})).toThrow();
    expect(() => engine.parseParams(null)).toThrow();
    expect(engine.maxPayoutMult({ side: 'tie' })).toBe(9);
    expect(engine.maxPayoutMult({ side: 'banker' })).toBe(1.95);
  });

  it('follows the standard third-card tableau', () => {
    // player stood (6/7): banker draws on 0–5
    expect(bankerDraws(5, null)).toBe(true);
    expect(bankerDraws(6, null)).toBe(false);
    // player drew: banker by its points and the player's third card
    for (let t = 0; t <= 9; t++) {
      const third = C(t === 0 ? 13 : t);
      expect(bankerDraws(2, third)).toBe(true);
      expect(bankerDraws(3, third)).toBe(t !== 8);
      expect(bankerDraws(4, third)).toBe(t >= 2 && t <= 7);
      expect(bankerDraws(5, third)).toBe(t >= 4 && t <= 7);
      expect(bankerDraws(6, third)).toBe(t === 6 || t === 7);
      expect(bankerDraws(7, third)).toBe(false);
    }
    // naturals stop all drawing; P1 B1 P2 B2 order
    const seq = (cards: Card[]) => { let i = 0; return () => cards[i++]; };
    const nat = playCoup(seq([C(4), C(3), C(4), C(4), C(9), C(9)]));
    expect(nat.player).toHaveLength(2);
    expect(nat.banker).toHaveLength(2);
    expect(nat.natural).toBe(true);
    // player 6 stands, banker 5 draws
    const c2 = playCoup(seq([C(3), C(2), C(3), C(3), C(1), C(1)]));
    expect(c2.player).toHaveLength(2);
    expect(c2.banker).toHaveLength(3);
    // player 5 draws an 8, banker 3 stands
    const c3 = playCoup(seq([C(2), C(1), C(3), C(2), C(8), C(1)]));
    expect(c3.player).toHaveLength(3);
    expect(c3.banker).toHaveLength(2);
    expect(baccaratPoints([C(13), C(9), C(5)])).toBe(4);
  });

  it('pays player 2.00, banker 1.95, tie 9.00 and pushes on a tie', () => {
    const sides: BaccaratSide[] = ['player', 'banker', 'tie'];
    expect(sides.map((s) => baccaratPayout(s, 'player'))).toEqual([2, 0, 0]);
    expect(sides.map((s) => baccaratPayout(s, 'banker'))).toEqual([0, 1.95, 0]);
    expect(sides.map((s) => baccaratPayout(s, 'tie'))).toEqual([1, 1, 9]);
    // through the engine: P 9+K = 9 vs B 7+Q = 7 (natural) → player wins
    const w = engine.start(shoeRng([code(9), code(7), code(13), code(12)]), { side: 'player' });
    expect(w.done).toBe(true);
    expect(w.view.winner).toBe('player');
    expect(w.outcome!.payoutMult).toBe(2);
    expect(w.outcome!.summary).toBe('閒 9 · 莊 7 · 押閒');
    // tie 7–7: banker bet pushes
    const t = engine.start(shoeRng([code(3), code(4), code(4), code(3)]), { side: 'banker' });
    expect(t.view.winner).toBe('tie');
    expect(t.outcome!.payoutMult).toBe(1);
  });

  it('has the standard 8-deck RTP (exact enumeration)', () => {
    // Value counts in an 8-deck shoe: 0 (10/J/Q/K) 128 cards, 1–9 32 each.
    const counts = [128, 32, 32, 32, 32, 32, 32, 32, 32, 32];
    const rankFor = (v: number) => (v === 0 ? 13 : v);
    const prob: Record<BaccaratSide, number> = { player: 0, banker: 0, tie: 0 };
    const seq: number[] = [0, 0, 0, 0, 0, 0];
    const rec = (depth: number, p: number, left: number) => {
      if (depth === 6) {
        let i = 0;
        const coup = playCoup(() => C(rankFor(seq[i++])));
        const pp = baccaratPoints(coup.player);
        const bp = baccaratPoints(coup.banker);
        prob[pp === bp ? 'tie' : pp > bp ? 'player' : 'banker'] += p;
        return;
      }
      for (let v = 0; v < 10; v++) {
        if (counts[v] === 0) continue;
        const q = counts[v] / left;
        counts[v]--;
        seq[depth] = v;
        rec(depth + 1, p * q, left - 1);
        counts[v]++;
      }
    };
    rec(0, 1, 416);
    const ev = (side: BaccaratSide) => (['player', 'banker', 'tie'] as BaccaratSide[]).reduce((s, w) => s + prob[w] * baccaratPayout(side, w), 0);
    console.log(`baccarat exact: P(player) ${prob.player.toFixed(6)} P(banker) ${prob.banker.toFixed(6)} P(tie) ${prob.tie.toFixed(6)} · EV player ${ev('player').toFixed(5)} banker ${ev('banker').toFixed(5)} tie ${ev('tie').toFixed(5)}`);
    expect(prob.player + prob.banker + prob.tie).toBeCloseTo(1, 9);
    expect(prob.banker).toBeCloseTo(0.458597, 5);
    expect(prob.player).toBeCloseTo(0.446247, 5);
    expect(prob.tie).toBeCloseTo(0.095156, 5);
    for (const side of ['player', 'banker', 'tie'] as BaccaratSide[]) expect(ev(side)).toBeLessThan(1);
    expect(ev('player')).toBeCloseTo(0.9876, 4);
    expect(ev('banker')).toBeCloseTo(0.9894, 4);
    for (const c of rtpCases) expect(c.expected).toBeCloseTo(ev((c.params as { side: BaccaratSide }).side), 3);
    expect(BACCARAT_PAY.player).toBe(2);
  }, 30_000);
});
