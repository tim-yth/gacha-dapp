// Every real engine end to end through the API: play rounds with the module's own
// rtpCases (params + policy), then rotate seeds and replay each stored round. Catches
// engine state that doesn't survive the JSON round trip through D1.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crashTimingFrom } from '../server/app';
import { GAME_IDS } from '../shared/catalog';
import type { GameId } from '../shared/catalog';
import { EngineError, payoutCents, replay } from '../shared/engine';
import type { RtpCase } from '../shared/engine';
import * as crashModule from '../shared/games/crash';
import { ENGINES } from '../shared/games/index';
import { basicStrategy, SHOE_DECKS } from '../shared/games/blackjack';
import type { BlackjackView } from '../shared/games/blackjack';
import { createHarness, expectLedgerConsistent } from './helpers';
import type { Harness, TestClient } from './helpers';

const ROUNDS_PER_CASE = 2;
const MAX_STEPS = 200;

let h: Harness;
beforeAll(async () => {
  h = await createHarness({ deps: { engines: ENGINES, crash: crashTimingFrom(crashModule) } });
});
afterAll(async () => {
  await h.dispose();
});

function isPlaceholder(game: GameId): boolean {
  try {
    ENGINES[game].parseParams({});
    return false;
  } catch (e) {
    return e instanceof EngineError && e.code === 'NOT_READY';
  }
}

async function playRound(p: TestClient, game: GameId, c: RtpCase): Promise<string> {
  h.clock.now += 1000; // stay under the per-account request limit
  let r = await p.post(`/api/games/${game}/start`, { amount: 1, params: c.params });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const id = r.body.play.id;
  for (let step = 0; !r.body.done; step++) {
    expect(step).toBeLessThan(MAX_STEPS);
    const action = c.policy!(r.body.view, step) as { type?: string; at?: number };
    h.clock.now += 1000;
    if (game === 'crash') {
      if (action.type === 'end') r = await p.get(`/api/plays/${id}/wait`);
      else {
        const target = r.body.play.createdAt + crashModule.crashMsFor(action.at!);
        if (h.clock.now < target) h.clock.now = target;
        r = await p.post(`/api/plays/${id}/act`, { action });
      }
    } else r = await p.post(`/api/plays/${id}/act`, { action });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }
  return id;
}

describe('real engines through the API', () => {
  for (const game of GAME_IDS) {
    it(`${game}: rounds settle, mint cards and replay from revealed seeds`, async () => {
      if (isPlaceholder(game)) return;
      const mod = (await import(`../shared/games/${game}.ts`)) as { rtpCases?: RtpCase[] };
      const cases = (mod.rtpCases ?? []).slice(0, 1);
      if (cases.length === 0) return;
      const p = h.client();
      await p.boot();
      await p.post('/api/wallet/faucet');
      const ids: string[] = [];
      for (const c of cases) for (let i = 0; i < ROUNDS_PER_CASE; i++) ids.push(await playRound(p, game, c));
      await p.post('/api/fairness/rotate');
      for (const id of ids) {
        const d = (await p.get(`/api/plays/${id}`)).body;
        expect(d.play.status).toBe('settled');
        expect(d.card).not.toBeNull();
        const f = d.play.fairness;
        const step = replay(ENGINES[game], { serverSeed: f.serverSeed, clientSeed: f.clientSeed, nonce: f.nonce }, d.play.params, d.actions);
        expect(step.done).toBe(true);
        expect(step.view).toEqual(d.view);
        expect(payoutCents(Math.round(d.play.amount * 100), step.outcome!.payoutMult) / 100).toBe(d.play.payout);
        expect(Math.round(step.stakeUnits * d.play.amount * 100) / 100).toBe(d.play.stake);
        expect(d.card.buyback).toBe(d.play.payout);
      }
    });
  }
});

describe('old blackjack table', () => {
  it('new rounds must use the six-deck shoe; the single-deck params only replay old rounds', async () => {
    const p = h.client();
    await p.boot();
    for (const params of [{}, null, [], { decks: 1 }, undefined]) {
      const r = await p.post('/api/games/blackjack/start', { amount: 1, params });
      expect(r.status, JSON.stringify(params)).toBe(400);
      expect(r.body.error.code).toBe('BAD_INPUT');
    }
    expect((await p.post('/api/games/blackjack/start', { amount: 1, params: { decks: SHOE_DECKS } })).status).toBe(200);
    // Old rounds still replay with {} (single deck, no split).
    expect(replay(ENGINES.blackjack, { serverSeed: 's', clientSeed: 'c', nonce: 0 }, {}).state.decks).toBe(1);
  });
});

describe('blackjack split through the API', () => {
  it('charges each extra base bet, settles both hands and replays', async () => {
    const p = h.client();
    const acct = await p.boot();
    // Split whenever allowed so a few rounds are enough.
    const c: RtpCase = {
      label: 'split',
      params: { decks: SHOE_DECKS },
      policy: (v: BlackjackView) => ({ type: v.canSplit ? 'split' : basicStrategy(v.player, v.dealer[0], v.canDouble) }),
    };
    const split: string[] = [];
    for (let i = 0; i < 400 && split.length < 3; i++) {
      if (i % 40 === 0) await p.post('/api/wallet/faucet');
      const id = await playRound(p, 'blackjack', c);
      const d = (await p.get(`/api/plays/${id}`)).body;
      if (d.view.split) split.push(id);
    }
    expect(split.length).toBe(3);
    await p.post('/api/fairness/rotate');
    for (const id of split) {
      const d = (await p.get(`/api/plays/${id}`)).body;
      expect(d.actions[0]).toEqual({ type: 'split' });
      const units = d.view.hands.reduce((n: number, hand: { doubled: boolean }) => n + (hand.doubled ? 2 : 1), 0);
      expect(d.play.stake).toBe(units);
      const f = d.play.fairness;
      const step = replay(ENGINES.blackjack, { serverSeed: f.serverSeed, clientSeed: f.clientSeed, nonce: f.nonce }, d.play.params, d.actions);
      expect(step.view).toEqual(d.view);
      expect(payoutCents(100, step.outcome!.payoutMult) / 100).toBe(d.play.payout);
    }
    await expectLedgerConsistent(h.db, acct.id);
  }, 120_000);
});
