import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, expectLedgerConsistent } from './helpers';
import type { Harness } from './helpers';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

const MIN = 60_000;

describe('faucet (testnet)', () => {
  it('adds 100.00 once per hour and reports the next claim time', async () => {
    const p = h.client();
    const acct = await p.boot();
    const t0 = h.clock.now;
    try {
      const first = await p.post('/api/wallet/faucet');
      expect(first.body).toEqual({ ok: true, balance: 200, nextClaimAt: t0 + 60 * MIN });
      expect((await p.get('/api/me')).body.account.faucetNextAt).toBe(t0 + 60 * MIN);
      h.clock.now = t0 + 59 * MIN;
      const early = await p.post('/api/wallet/faucet');
      expect(early.status).toBe(429);
      expect(early.body).toMatchObject({ ok: false, error: { code: 'COOLDOWN' }, nextClaimAt: t0 + 60 * MIN });
      h.clock.now = t0 + 60 * MIN;
      expect((await p.post('/api/wallet/faucet')).body).toEqual({ ok: true, balance: 300, nextClaimAt: t0 + 120 * MIN });
      expect((await p.get('/api/me')).body.account.balance).toBe(300);
    } finally {
      h.clock.now = t0;
    }
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('is closed on mainnet, where new accounts start at 0', async () => {
    const m = await createHarness({ env: { MODE: 'mainnet' } });
    try {
      const p = m.client();
      const boot = (await p.post('/api/session')).body;
      expect(boot.account.balance).toBe(0);
      expect(boot.config).toMatchObject({ mode: 'mainnet', faucet: null, network: { chainId: 56 } });
      const r = await p.post('/api/wallet/faucet');
      expect(r.status).toBe(403);
      expect(r.body.error).toEqual({ code: 'FORBIDDEN', message: '正式上線後開放。' });
      expect((await p.post('/api/games/dice/start', { amount: 1, params: { mult: 1 } })).status).toBe(402);
    } finally {
      await m.dispose();
    }
  });
});

describe('ledger', () => {
  it('pages newest first with signed amounts and running balances', async () => {
    const p = h.client();
    await p.boot();
    for (let i = 0; i < 4; i++) await p.post('/api/games/dice/start', { amount: 1, params: { mult: 0 } });
    const all = (await p.get('/api/wallet/ledger')).body;
    expect(all.entries.map((e: any) => [e.kind, e.amount, e.balanceAfter])).toEqual([
      ['bet', -1, 96], ['bet', -1, 97], ['bet', -1, 98], ['bet', -1, 99], ['grant', 100, 100],
    ]);
    expect(all.entries[0].ref).toMatch(/^[0-9a-z]{17}$/);
    const p1 = (await p.get('/api/wallet/ledger?limit=2')).body;
    const p2 = (await p.get(`/api/wallet/ledger?limit=2&cursor=${p1.nextCursor}`)).body;
    const p3 = (await p.get(`/api/wallet/ledger?limit=2&cursor=${p2.nextCursor}`)).body;
    expect([...p1.entries, ...p2.entries, ...p3.entries].map((e: any) => e.id)).toEqual(all.entries.map((e: any) => e.id));
    expect(p3.nextCursor).toBeNull();
  });
});

describe('admin', () => {
  it('requires a correct key', async () => {
    const p = h.client();
    expect((await p.get('/api/admin/report')).status).toBe(403);
    expect((await p.get('/api/admin/report', { 'x-admin-key': 'wrong-key-wrong-key' })).status).toBe(403);
    expect((await p.post('/api/admin/pause', { paused: true }, { 'x-admin-key': 'nope' })).status).toBe(403);
    const short = await createHarness({ env: { ADMIN_KEY: 'short' } });
    try {
      expect((await short.client().get('/api/admin/report', { 'x-admin-key': 'short' })).status).toBe(403);
    } finally {
      await short.dispose();
    }
  });

  it('reports players, turnover, payouts and RTP per game', async () => {
    const r = await createHarness();
    try {
      const key = { 'x-admin-key': r.env.ADMIN_KEY! };
      const a = r.client();
      await a.boot();
      const b = r.client();
      await b.boot();
      const c1 = (await a.post('/api/games/dice/start', { amount: 10, params: { mult: 2 } })).body.card; // minted 20
      await a.post('/api/games/dice/start', { amount: 10, params: { mult: 0 } }); // minted 0
      await b.post('/api/games/dice/start', { amount: 20, params: { mult: 1.5 } }); // minted 30, kept below
      await a.post('/api/cards/sell', { ids: [c1.id] });
      const kept = (await b.get('/api/cards?status=escrow')).body.cards[0];
      await b.post('/api/cards/keep', { ids: [kept.id] });
      await b.post('/api/games/blackjack/start', { amount: 5, params: {} }); // active
      const rep = (await r.client().get('/api/admin/report', key)).body;
      expect(rep).toMatchObject({
        ok: true,
        mode: 'testnet',
        paused: false,
        players: { total: 2, guests: 2, wallets: 0 },
        rounds: { settled: 3, active: 1 },
        turnover: 45,
        payouts: { minted: 50, realised: 20, pending: 0, kept: 30, expired: 0 },
        rtp: 1.25,
        realisedRtp: 0.5,
        pendingLiability: 0,
      });
      expect(rep.games).toEqual([
        { game: 'blackjack', rounds: 0, turnover: 5, payouts: { minted: 0, realised: 0, pending: 0, kept: 0, expired: 0 }, rtp: null, realisedRtp: null },
        { game: 'dice', rounds: 3, turnover: 40, payouts: { minted: 50, realised: 20, pending: 0, kept: 30, expired: 0 }, rtp: 1.25, realisedRtp: 0.5 },
      ]);
    } finally {
      await r.dispose();
    }
  });
});
