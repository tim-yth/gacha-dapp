import { describe, expect, it } from 'vitest';
import type { Step } from '../engine';
import { EngineError, replay } from '../engine';
import type { Rng } from '../fair';
import { createRng } from '../fair';
import type { Hand, RpsAction, RpsState, RpsView } from './rps';
import { BEATS, engine, HANDS, judge, RPS_LADDER, RPS_MAX_WINS, rtpCases } from './rps';

/** Rng whose int(3) returns the scripted opponent hands. */
function oppRng(hands: Hand[]): Rng {
  let i = 0;
  return {
    next: () => HANDS.indexOf(hands[i++]) / 3,
    int: (n: number) => {
      if (n !== 3) throw new Error('rps uses int(3)');
      const h = hands[i++];
      if (!h) throw new Error('script exhausted');
      return HANDS.indexOf(h);
    },
    get cursor() {
      return i;
    },
  };
}

const LOSES_TO: Record<Hand, Hand> = { rock: 'paper', paper: 'scissors', scissors: 'rock' };

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

function play(rng: Rng, actions: RpsAction[]): Step<RpsState, RpsView> {
  let s = engine.start(rng, {});
  for (const a of actions) s = engine.act!(rng, s.state, a);
  return s;
}

const T = (hand: Hand): RpsAction => ({ type: 'throw', hand });

describe('rps', () => {
  it('judges hands', () => {
    for (const h of HANDS) {
      expect(judge(h, h)).toBe('tie');
      expect(judge(h, BEATS[h])).toBe('win');
      expect(judge(h, LOSES_TO[h])).toBe('loss');
    }
  });

  it('starts with nothing hidden and no randomness used', () => {
    const r1 = createRng('a', 'b', 1);
    const r2 = createRng('zz', 'yy', 99);
    const a = engine.start(r1, engine.parseParams({}));
    const b = engine.start(r2, {});
    expect(r1.cursor).toBe(0);
    expect(a.view).toEqual(b.view);
    expect(a.done).toBe(false);
    expect(a.view).toEqual({ wins: 0, mult: 1, throwsCount: 0, throws: [], status: 'active', next: 1.98 });
  });

  it('ties replay, wins climb the ladder, a loss ends at 0', () => {
    const rng = oppRng(['rock', 'scissors', 'paper', 'paper']);
    let s = engine.start(rng, {});
    s = engine.act!(rng, s.state, T('rock')); // tie
    expect(s.view).toMatchObject({ wins: 0, mult: 1, throwsCount: 1, status: 'active' });
    expect(s.done).toBe(false);
    s = engine.act!(rng, s.state, T('rock')); // beats scissors
    expect(s.view).toMatchObject({ wins: 1, mult: 1.98, next: 3.92, status: 'active' });
    s = engine.act!(rng, s.state, T('scissors')); // beats paper
    expect(s.view).toMatchObject({ wins: 2, mult: 3.92 });
    s = engine.act!(rng, s.state, T('rock')); // loses to paper
    expect(s.done).toBe(true);
    expect(s.outcome).toEqual({ payoutMult: 0, summary: '連勝 2 局後輸' });
    expect(s.view.throws.map((t) => t.result)).toEqual(['tie', 'win', 'win', 'loss']);
  });

  it('pays the ladder on 領取 and only after a win', () => {
    const rng = oppRng(['scissors', 'scissors', 'scissors']);
    const s0 = engine.start(rng, {});
    expect(() => engine.act!(rng, s0.state, { type: 'cashout' })).toThrow(EngineError);
    const s = play(oppRng(['scissors', 'scissors', 'scissors']), [T('rock'), T('rock'), T('rock'), { type: 'cashout' }]);
    expect(s.done).toBe(true);
    expect(s.outcome!.payoutMult).toBe(7.76);
    expect(s.view.status).toBe('cashed');
    expect(() => engine.act!(rng, s.state, T('rock'))).toThrow(/結束/);
  });

  it('ends at the 10th win', () => {
    const s = play(oppRng(Array(10).fill('scissors')), Array(10).fill(T('rock')));
    expect(s.done).toBe(true);
    expect(s.view.status).toBe('maxed');
    expect(s.outcome!.payoutMult).toBe(RPS_LADDER[RPS_MAX_WINS]);
    expect(engine.maxPayoutMult({})).toBe(925.45);
  });

  it('keeps the ladder at or below 99% per decided throw', () => {
    expect(RPS_LADDER.slice(0, 6)).toEqual([1, 1.98, 3.92, 7.76, 15.36, 30.41]);
    // ties replay, so k straight wins happen with chance 1/2^k
    for (let k = 1; k <= RPS_MAX_WINS; k++) {
      const ev = RPS_LADDER[k] / 2 ** k;
      expect(ev).toBeLessThanOrEqual(0.99 ** k + 1e-12);
    }
    for (const c of rtpCases) expect(c.expected).toBeLessThanOrEqual(0.99);
  });

  it('never mutates the state it is given', () => {
    const rng = oppRng(['scissors', 'rock', 'paper']);
    let s = engine.start(rng, {});
    for (const a of [T('rock'), T('rock'), T('scissors')]) {
      const before = JSON.stringify(s.state);
      const frozen = deepFreeze(s.state);
      s = engine.act!(rng, frozen, a);
      expect(JSON.stringify(frozen)).toBe(before);
    }
  });

  it('validates actions', () => {
    for (const raw of [undefined, {}, { type: 'throw' }, { type: 'throw', hand: 'lizard' }, { type: 'stand' }]) {
      expect(() => engine.parseAction!(raw)).toThrow(EngineError);
    }
    expect(engine.parseAction!({ type: 'throw', hand: 'paper', x: 1 })).toEqual({ type: 'throw', hand: 'paper' });
  });

  it('replays a round from seeds and actions', () => {
    const seeds = { serverSeed: 'r', clientSeed: 'p', nonce: 5 };
    const actions = [T('rock'), T('paper'), T('scissors'), T('rock'), { type: 'cashout' }];
    expect(replay(engine, seeds, {}, actions)).toEqual(replay(engine, seeds, {}, actions));
  });

  it('simulates each RTP case close to its exact value', () => {
    for (const c of rtpCases) {
      const N = 20000;
      let sum = 0;
      let sq = 0;
      for (let nonce = 0; nonce < N; nonce++) {
        const rng = createRng('sim', 'rps', nonce);
        let s = engine.start(rng, engine.parseParams(c.params));
        for (let i = 0; !s.done; i++) s = engine.act!(rng, s.state, engine.parseAction!(c.policy!(s.view, i)));
        sum += s.outcome!.payoutMult;
        sq += s.outcome!.payoutMult ** 2;
      }
      const mean = sum / N;
      const se = Math.sqrt((sq / N - mean * mean) / N);
      expect(Math.abs(mean - c.expected!)).toBeLessThan(5 * se + 1e-9);
    }
  });
});
