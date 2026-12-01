import { describe, expect, it } from 'vitest';
import { EngineError, replay } from '../engine';
import { createRng } from '../fair';
import { engine, KENO_PAY, kenoChance, kenoPay, rtpCases, settle } from './keno';

const TEN = [3, 7, 11, 15, 19, 23, 27, 31, 35, 39];

describe('keno', () => {
  it('validates exactly 10 distinct picks in 1–40', () => {
    const bad = [undefined, {}, { picks: 'x' }, { picks: TEN.slice(0, 9) }, { picks: [...TEN, 40] }, { picks: [...TEN.slice(0, 9), 3] }, { picks: [...TEN.slice(0, 9), 41] }, { picks: [...TEN.slice(0, 9), 0] }, { picks: [...TEN.slice(0, 9), 2.5] }, { picks: [...TEN.slice(0, 9), '4'] }];
    for (const raw of bad) {
      let err: unknown;
      try {
        engine.parseParams(raw);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(EngineError);
      expect((err as EngineError).code).toBe('BAD_INPUT');
    }
    expect(engine.parseParams({ picks: [...TEN].reverse() })).toEqual({ picks: TEN });
  });

  it('draws 10 distinct numbers deterministically', () => {
    const seeds = { serverSeed: 'k', clientSeed: 'e', nonce: 1 };
    const a = replay(engine, seeds, { picks: TEN });
    expect(a).toEqual(replay(engine, seeds, { picks: TEN }));
    expect(new Set(a.view.drawn).size).toBe(10);
    for (const n of a.view.drawn) expect(n >= 1 && n <= 40).toBe(true);
    expect(a.view.hits).toEqual(a.view.drawn.filter((n) => TEN.includes(n)));
    expect(a.outcome!.payoutMult).toBe(kenoPay(a.view.hits.length));
    const rng = createRng('k', 'e', 2);
    engine.start(rng, { picks: TEN });
    expect(rng.cursor).toBe(39);
  });

  it('keeps the legacy paytable', () => {
    expect(KENO_PAY).toEqual({ 3: 0.05, 4: 0.5, 5: 11, 6: 46, 7: 190, 8: 600, 9: 3000, 10: 10000 });
    expect(kenoPay(2)).toBe(0);
    expect(settle({ picks: TEN }, TEN).outcome!.payoutMult).toBe(10000);
    expect(settle({ picks: TEN }, [1, 2, 4, 5, 6, 8, 9, 10, 12, 13]).outcome!.payoutMult).toBe(0);
    expect(settle({ picks: TEN }, [3, 7, 11, 1, 2, 4, 5, 6, 8, 9]).outcome!.payoutMult).toBe(0.05);
    expect(engine.maxPayoutMult({ picks: TEN })).toBe(10000);
  });

  it('returns 99.04% (exact hypergeometric)', () => {
    let p = 0;
    let ev = 0;
    for (let k = 0; k <= 10; k++) {
      p += kenoChance(k);
      ev += kenoChance(k) * kenoPay(k);
    }
    expect(p).toBeCloseTo(1, 12);
    expect(ev).toBeLessThanOrEqual(0.991);
    expect(ev).toBeCloseTo(0.990424, 6);
    for (const c of rtpCases) expect(c.expected).toBeCloseTo(ev, 4);
  });

  it('draws match the hypergeometric distribution', () => {
    const N = 20000;
    const hist = new Array(11).fill(0);
    let hits = 0;
    for (let nonce = 0; nonce < N; nonce++) {
      const s = engine.start(createRng('sim', 'keno', nonce), { picks: TEN });
      hist[s.view.hits.length]++;
      hits += s.view.hits.length;
    }
    expect(hits / N).toBeCloseTo(2.5, 1);
    for (let k = 0; k <= 4; k++) expect(Math.abs(hist[k] / N - kenoChance(k))).toBeLessThan(0.015);
  });
});
