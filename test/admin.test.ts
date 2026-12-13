// Operator dashboard API (/api/admin/overview, series, games, players, plays, system, money):
// key checks and lock-out, the numbers against rounds with known payouts, money on two networks,
// and a TRON network ("T…" addresses, Tronscan link templates, TRX with 6 decimals).
import { privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rtpCheck } from '../server/admin-stats';
import type { ChainClient } from '../server/money/chain';
import { fromTron, toTron } from '../shared/tron';
import { addrUrl, txUrl } from '../src/admin/format';
import { createHarness, T0 } from './helpers';
import type { Harness, TestClient } from './helpers';

const HOUR = 3_600_000;
const ENDPOINTS = ['overview', 'series', 'games', 'players', 'players/x', 'plays', 'system', 'report'];

describe('admin key', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('refuses every dashboard route without the right key', async () => {
    const p = h.client();
    for (const e of ENDPOINTS) {
      expect((await p.get(`/api/admin/${e}`)).status).toBe(403);
      expect((await h.client().get(`/api/admin/${e}`, { 'x-admin-key': 'not-the-admin-key-0000' })).status).toBe(403);
    }
  });

  it('locks an IP out after 10 wrong keys, even for the right key, until the window ends', async () => {
    const key = { 'x-admin-key': h.env.ADMIN_KEY! };
    const bad = { 'x-admin-key': 'wrong-wrong-wrong-wrong' };
    h.clock.now = T0 + 50 * HOUR; // start of a fresh 10-minute window
    const p = h.client('10.200.0.1');
    for (let i = 0; i < 10; i++) expect((await p.get('/api/admin/overview', bad)).status).toBe(403);
    const locked = await p.get('/api/admin/overview', bad);
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('RATE_LIMITED');
    expect((await p.get('/api/admin/overview', key)).status).toBe(429);
    // Someone else is not affected.
    expect((await h.client('10.200.0.2').get('/api/admin/overview', key)).status).toBe(200);
    h.clock.now += 10 * 60_000;
    expect((await p.get('/api/admin/overview', key)).status).toBe(200);
    // Right keys don't count as misses.
    for (let i = 0; i < 12; i++) expect((await p.get('/api/admin/games', key)).status).toBe(200);
  });
});

describe('rtpCheck', () => {
  const flip = (n: number, wins: number) => ({ n, stake: n * 100, payout: wins * 198, pp: wins * 198 * 198, ps: wins * 198 * 100, ss: n * 100 * 100 });
  it('judges only with enough rounds and flags more than 3 standard errors', () => {
    expect(rtpCheck(flip(100, 60), 0.99).flag).toBe('few');
    const fair = rtpCheck(flip(2000, 1000), 0.99);
    expect(fair.rtp).toBeCloseTo(0.99, 10);
    expect(fair.se).toBeCloseTo(0.99 / Math.sqrt(2000), 3);
    expect(fair.flag).toBe('ok');
    expect(rtpCheck(flip(2000, 1100), 0.99).flag).toBe('high');
    expect(rtpCheck(flip(2000, 900), 0.99).flag).toBe('low');
    // Same payout every round: no spread, any difference is real.
    expect(rtpCheck({ n: 1000, stake: 100_000, payout: 150_000, pp: 1000 * 150 ** 2, ps: 1000 * 150 * 100, ss: 1000 * 100 ** 2 }, 0.99)).toEqual({ rtp: 1.5, se: 0, flag: 'high' });
    expect(rtpCheck({ n: 1, stake: 100, payout: 0, pp: 0, ps: 0, ss: 10_000 }, 0.99)).toEqual({ rtp: 0, se: null, flag: 'few' });
  });
});

describe('dashboard numbers', () => {
  let h: Harness;
  let a: TestClient;
  let b: TestClient;
  let aId: string;
  let bId: string;
  const key = () => ({ 'x-admin-key': h.env.ADMIN_KEY! });
  const get = async (path: string) => {
    const r = await h.client().get(path, key());
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    h = await createHarness();
    a = h.client();
    aId = (await a.boot()).id;
    h.clock.now += 1000;
    b = h.client();
    bId = (await b.boot()).id;
    // Day 0: a stakes 10 at 2x (sold back) and 10 at 0x; b stakes 20 at 1.5x (kept) and leaves a round open.
    const c1 = (await a.post('/api/games/dice/start', { amount: 10, params: { mult: 2 } })).body.card;
    await a.post('/api/games/dice/start', { amount: 10, params: { mult: 0 } });
    await a.post('/api/cards/sell', { ids: [c1.id] });
    await b.post('/api/games/dice/start', { amount: 20, params: { mult: 1.5 } });
    await b.post('/api/games/blackjack/start', { amount: 5, params: {} });
    // Two days later: b wins 125 on 50 (big by amount), then a wins 60x on 1 (big by multiplier).
    h.clock.now += 48 * HOUR;
    await b.post('/api/games/dice/start', { amount: 50, params: { mult: 2.5 } });
    h.clock.now += 1000;
    await a.post('/api/games/dice/start', { amount: 1, params: { mult: 60 } });
    await a.post('/api/limits/pause', { kind: 'break', period: '24h' });
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('overview: totals for the range and what is owed now', async () => {
    const all = await get('/api/admin/overview?range=all');
    expect(all).toMatchObject({
      ok: true,
      range: 'all',
      since: null,
      mode: 'testnet',
      paused: false,
      players: { new: 2, active: 2, total: 2 },
      rounds: { settled: 5, open: 1 },
      stake: 91,
      payout: 235,
      net: -144,
      balances: { total: 124, wallets: 0, guests: 124 },
      unsoldCards: { count: 3, total: 215, wallets: 0 },
      pendingWithdrawals: { count: 0, total: 0 },
      money: null,
      safety: { owed: 0, reserve: null, ratio: null },
    });
    expect(all.rtp).toBeCloseTo(235 / 91, 10);
    const day = await get('/api/admin/overview?range=24h');
    expect(day).toMatchObject({ players: { new: 0, active: 2, total: 2 }, rounds: { settled: 2, open: 0 }, stake: 51, payout: 185, net: -134 });
    const week = await get('/api/admin/overview?range=7d');
    expect(week).toMatchObject({ rounds: { settled: 5, open: 1 }, stake: 91 });
    expect((await h.client().get('/api/admin/overview?range=1y', key())).status).toBe(400);
  });

  it('series: hourly and daily buckets add up to the range totals', async () => {
    const hours = await get('/api/admin/series?range=24h');
    expect(hours.bucket).toBe('hour');
    expect(hours.points.length).toBeGreaterThanOrEqual(24);
    expect(hours.points.length).toBeLessThanOrEqual(25);
    const sum = (pts: any[], k: string) => Math.round(pts.reduce((s, p) => s + p[k], 0) * 100) / 100;
    expect([sum(hours.points, 'stake'), sum(hours.points, 'payout'), sum(hours.points, 'net'), sum(hours.points, 'rounds')]).toEqual([51, 185, -134, 2]);
    const busy = hours.points.filter((p: any) => p.rounds > 0);
    expect(busy).toHaveLength(1);
    expect(busy[0].t % HOUR).toBe(0);
    const days = await get('/api/admin/series?range=7d&bucket=day');
    expect(days.points.length).toBeGreaterThanOrEqual(7);
    expect([sum(days.points, 'stake'), sum(days.points, 'payout'), sum(days.points, 'rounds')]).toEqual([91, 235, 5]);
    // Days start at midnight Taipei time.
    expect((days.points[0].t + 8 * HOUR) % (24 * HOUR)).toBe(0);
    expect((await h.client().get('/api/admin/series?range=all&bucket=hour', key())).status).toBe(400);
  });

  it('games: every game listed, with stake, payout, RTP against the label and the biggest win', async () => {
    const g = await get('/api/admin/games');
    expect(g.games).toHaveLength(25);
    const dice = g.games.find((x: any) => x.game === 'dice');
    expect(dice).toMatchObject({ rounds: 5, players: 2, stake: 91, payout: 235, net: -144, labelRtp: 0.99, flag: 'few', maxPayout: 125, maxMult: 60 });
    expect(dice.rtp).toBeCloseTo(235 / 91, 10);
    expect(g.games.find((x: any) => x.game === 'blackjack')).toMatchObject({ rounds: 0, stake: 0, rtp: null, flag: 'few' });
    const recent = await get('/api/admin/games?range=24h');
    expect(recent.games.find((x: any) => x.game === 'dice')).toMatchObject({ rounds: 2, stake: 51, payout: 185 });
  });

  it('players: sorted lists, search, and one player in full', async () => {
    const order = async (sort: string) => (await get(`/api/admin/players?sort=${sort}`)).players.map((p: any) => p.id);
    expect(await order('wagered')).toEqual([bId, aId]);
    expect(await order('net')).toEqual([aId, bId]);
    expect(await order('recent')).toEqual([aId, bId]);
    expect(await order('new')).toEqual([bId, aId]);
    const list = await get('/api/admin/players?sort=wagered');
    expect(list.players[1]).toMatchObject({ id: aId, kind: 'guest', balance: 99, wagered: 21, returned: 20, net: -1, plays: 3, pause: 'break' });
    expect(list.players[0]).toMatchObject({ id: bId, balance: 25, wagered: 75, plays: 2, pause: null });
    expect(list.players[1].lastPlayAt).toBe(h.clock.now);
    const found = await get(`/api/admin/players?q=${bId.slice(3, 12)}`);
    expect(found.players.map((p: any) => p.id)).toEqual([bId]);
    expect((await get('/api/admin/players?q=nobody-here')).players).toEqual([]);

    const one = await get(`/api/admin/players/${aId}`);
    expect(one.player).toMatchObject({ id: aId, balance: 99 });
    expect(one.cards).toMatchObject({ unsold: 1, unsoldTotal: 60, sold: 1, soldTotal: 20 });
    expect(one.recent).toEqual({ wagerDay: 1, lossDay: -59, wagerWeek: 21, lossWeek: -59 });
    expect(one.limits).toMatchObject({ wagerDay: null, pause: { kind: 'break', forever: false } });
    expect(one.limits.adultAt).not.toBeNull();
    expect(one.plays.map((p: any) => p.stake)).toEqual([1, 10, 10]);
    expect(one.ledger.map((l: any) => [l.kind, l.amount, l.balanceAfter])).toEqual([
      ['bet', -1, 99], ['buyback', 20, 100], ['bet', -10, 80], ['bet', -10, 90], ['grant', 100, 100],
    ]);
    expect(one.money).toEqual({ deposited: 0, withdrawn: 0, pending: 0 });
    expect((await h.client().get('/api/admin/players/nope', key())).status).toBe(404);
  });

  it('plays: newest first, big wins marked and filtered, paging', async () => {
    const all = await get('/api/admin/plays');
    expect(all.plays.map((p: any) => [p.accountId, p.stake, p.payout, p.status, p.big])).toEqual([
      [aId, 1, 60, 'settled', true],
      [bId, 50, 125, 'settled', true],
      [bId, 5, null, 'active', false],
      [bId, 20, 30, 'settled', false],
      [aId, 10, 0, 'settled', false],
      [aId, 10, 20, 'settled', false],
    ]);
    const big = await get('/api/admin/plays?filter=big');
    expect(big.plays.map((p: any) => p.payout)).toEqual([60, 125]);
    const next = await get(`/api/admin/plays?cursor=${all.plays[1].id}`);
    expect(next.plays).toHaveLength(4);
    expect((await get('/api/admin/plays?game=blackjack')).plays).toHaveLength(1);
  });

  it('system: rounds waiting for the chain, responsible play and the audit log', async () => {
    expect((await h.client().post('/api/admin/pause', { paused: true }, key())).status).toBe(200);
    const s = await get('/api/admin/system');
    expect(s.anchor).toMatchObject({ on: false, waiting: { rounds: 5 }, recent: [] });
    expect(s.anchor.waiting.seeds).toBeGreaterThanOrEqual(2);
    expect(s.responsible).toEqual({ adults: 2, withLimits: 0, onBreak: 1, excluded: 0, excludedForever: 0, pendingChanges: 0 });
    expect(s.audit[0]).toMatchObject({ actor: 'admin', action: 'pause', detail: { before: false, after: true } });
    expect((await get('/api/admin/overview')).paused).toBe(true);
    await h.client().post('/api/admin/pause', { paused: false }, key());
  });
});

describe('fund safety with deposits on', () => {
  const USDT = '0x1111111111111111111111111111111111111111' as const;
  const USDC = '0x2222222222222222222222222222222222222222' as const;
  const HOT = '0x3333333333333333333333333333333333333333' as const;
  const U = 10n ** 18n;
  const held: Record<string, bigint> = { [USDT.toLowerCase()]: 150n * U, [USDC.toLowerCase()]: 50n * U };
  const chain = {
    tokenBalance: async (token: string, owner: string) => (owner.toLowerCase() === HOT.toLowerCase() ? (held[token.toLowerCase()] ?? 0n) : 0n),
    nativeBalance: async () => 10n ** 17n,
  } as unknown as ChainClient;
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({
      env: {
        MONEY: 'on',
        CHAIN_ID: '97',
        DEPOSIT_ADDRESS: '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B',
        HOT_WALLET_ADDRESS: HOT,
        MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: USDT, decimals: 18 }, { symbol: 'USDC', address: USDC, decimals: 18 }]),
      },
      deps: { chain: () => chain },
    });
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('compares the withdrawal wallet with balances, unsold cards and pending withdrawals of wallet accounts', async () => {
    const alice = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
    const p = h.client();
    await p.boot();
    const n = await p.post('/api/auth/nonce', { address: alice.address, chainId: 97 });
    const v = await p.post('/api/auth/verify', { message: n.body.message, signature: await alice.signMessage({ message: n.body.message }) });
    const id = v.body.account.id;
    await p.adult();
    await p.post('/api/games/dice/start', { amount: 10, params: { mult: 3 } }); // balance 90, card 30 unsold
    await h.db
      .prepare(
        `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, created_at, updated_at)
         VALUES ('w1', ?, 97, 'USDT', ?, ?, 1000, '10000000000000000000', 'review', ?, ?)`,
      )
      .bind(id, USDT, alice.address, h.clock.now, h.clock.now)
      .run();
    const o = (await h.client().get('/api/admin/overview', { 'x-admin-key': h.env.ADMIN_KEY! })).body;
    expect(o.money).toMatchObject({ hot: { address: HOT, usd: 200, error: null }, deposited: 0, withdrawn: 0 });
    expect(o.pendingWithdrawals).toEqual({ count: 1, total: 10 });
    expect(o.unsoldCards).toMatchObject({ count: 1, total: 30, wallets: 30 });
    expect(o.safety.owed).toBe(130);
    expect(o.safety.reserve).toBe(200);
    expect(o.safety.ratio).toBeCloseTo(200 / 130, 10);
  });
});

describe('money on several networks', () => {
  const USDT = '0x1111111111111111111111111111111111111111' as const;
  const AMOY_USDT = '0x4444444444444444444444444444444444444444' as const;
  const HOT = '0x3333333333333333333333333333333333333333' as const;
  const DEP = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B' as const;
  const U = 10n ** 18n;
  let amoyDown = false;
  /** Balances of the hot wallet only; `down` makes every read fail like a node that is down. */
  const fake = (held: Record<string, bigint>, native: bigint, down: () => boolean) =>
    ({
      tokenBalance: async (token: string, owner: string) => {
        if (down()) throw new Error('node down');
        return owner.toLowerCase() === HOT.toLowerCase() ? (held[token.toLowerCase()] ?? 0n) : 0n;
      },
      nativeBalance: async () => {
        if (down()) throw new Error('node down');
        return native;
      },
    }) as unknown as ChainClient;
  const bsc = fake({ [USDT.toLowerCase()]: 150n * U }, 10n ** 17n, () => false);
  const amoy = fake({ [AMOY_USDT.toLowerCase()]: 20_000_000n }, 5n * 10n ** 16n, () => amoyDown);
  let h: Harness;
  let playerId: string;
  const get = async (path: string) => {
    const r = await h.client().get(path, { 'x-admin-key': h.env.ADMIN_KEY! });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    h = await createHarness({
      env: {
        MONEY: 'on',
        CHAIN_ID: '97',
        DEPOSIT_ADDRESS: DEP,
        HOT_WALLET_ADDRESS: HOT,
        MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: USDT, decimals: 18 }]),
        MONEY_CHAINS: JSON.stringify([{ chainId: 80002, tokens: [{ symbol: 'USDT', address: AMOY_USDT, decimals: 6 }] }]),
      },
      deps: { chain: (s) => (s.chainId === 80002 ? amoy : bsc) },
    });
    playerId = (await h.client().boot()).id;
    const now = h.clock.now;
    const withdrawal = (id: string, chainId: number, token: string, status: string, txHash: string | null) =>
      h.db
        .prepare(
          `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, nonce, tx_hash, created_at, updated_at)
           VALUES (?, ?, ?, 'USDT', ?, ?, 1000, '10', ?, ?, ?, ?, ?)`,
        )
        .bind(id, playerId, chainId, token, '0x8888888888888888888888888888888888888888', status, txHash ? 1 : null, txHash, now, now)
        .run();
    await withdrawal('wbsc', 97, USDT, 'review', null);
    await withdrawal('wamoy', 80002, AMOY_USDT, 'sent', `0x${'cd'.repeat(32)}`);
    const deposit = (id: string, chainId: number, token: string, account: string | null, status: string) =>
      h.db
        .prepare(
          `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, tx_hash, log_index, block_number, amount_raw,
             amount_cents, status, created_at) VALUES (?, ?, ?, 'USDT', ?, '0x5555555555555555555555555555555555555555', ?, 0, 1, '0', 2500, ?, ?)`,
        )
        .bind(id, account, chainId, token, `0x${id.padEnd(64, '0').slice(0, 64).replace(/[^0-9a-f]/g, 'e')}`, status, now)
        .run();
    await deposit('d1', 97, USDT, playerId, 'credited');
    await deposit('d2', 80002, AMOY_USDT, null, 'unmatched');
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('the money report lists every network with its own wallets, coin for fees and explorer; rows carry their network', async () => {
    const r = await get('/api/admin/money');
    expect(r.chain).toEqual({
      id: 97, name: 'BNB Smart Chain 測試網', shortName: 'BNB Chain', family: 'evm', explorer: 'https://testnet.bscscan.com',
      explorerTx: 'https://testnet.bscscan.com/tx/{hash}', explorerAddress: 'https://testnet.bscscan.com/address/{address}',
      nativeSymbol: 'BNB', nativeDecimals: 18, testnet: true,
    });
    expect(r.networks.map((n: any) => n.chain.id)).toEqual([97, 80002]);
    expect(r.networks[1].chain).toEqual({
      id: 80002, name: 'Polygon Amoy 測試網', shortName: 'Polygon', family: 'evm', explorer: 'https://amoy.polygonscan.com',
      explorerTx: 'https://amoy.polygonscan.com/tx/{hash}', explorerAddress: 'https://amoy.polygonscan.com/address/{address}',
      nativeSymbol: 'POL', nativeDecimals: 18, testnet: true,
    });
    expect(Object.keys(r.chains).map(Number).sort((a, b) => a - b)).toEqual([97, 80002]);
    expect(r.networks[0].wallets.hot).toEqual({ address: HOT, balances: { BNB: '0.1', USDT: '150' } });
    expect(r.networks[1].wallets.hot).toEqual({ address: HOT, balances: { POL: '0.05', USDT: '20' } });
    expect(r.networks[1].wallets.deposit.address).toBe(DEP);
    expect(r.wallets).toEqual(r.networks[0].wallets); // older pages
    expect(r.totals).toMatchObject({ deposited: 25, owed: 20 }); // across networks
    expect(r.waiting.map((w: any) => [w.id, w.chainId])).toEqual([['wbsc', 97]]);
    expect(r.inflight.map((w: any) => [w.id, w.chainId])).toEqual([['wamoy', 80002]]);
    expect(r.unmatchedDeposits.map((d: any) => [d.id, d.chainId])).toEqual([['d2', 80002]]);

    const o = await get('/api/admin/overview');
    expect(o.money.hot).toMatchObject({ address: HOT, usd: 170, error: null, tokens: { BNB: '0.1', USDT: '150' } });
    expect(o.money.hot.networks).toEqual([
      { chainId: 97, name: 'BNB Smart Chain 測試網', shortName: 'BNB Chain', address: HOT, nativeSymbol: 'BNB', usd: 150, tokens: { BNB: '0.1', USDT: '150' }, error: null },
      { chainId: 80002, name: 'Polygon Amoy 測試網', shortName: 'Polygon', address: HOT, nativeSymbol: 'POL', usd: 20, tokens: { POL: '0.05', USDT: '20' }, error: null },
    ]);
    expect(o.safety.reserve).toBe(170);
  });

  it('a network that cannot be read leaves the others readable', async () => {
    amoyDown = true;
    try {
      const r = await get('/api/admin/money');
      expect(r.networks[0].wallets.hot.balances).toEqual({ BNB: '0.1', USDT: '150' });
      expect(r.networks[1].wallets.hot.balances).toEqual({ error: 'node down' });
      expect(r.networks[1].wallets.deposit.balances).toEqual({ error: 'node down' });
      const o = await get('/api/admin/overview');
      expect(o.money.hot).toMatchObject({ usd: 150, error: 'Polygon: node down' });
      expect(o.money.hot.networks[1]).toMatchObject({ chainId: 80002, usd: null, error: 'node down' });
      expect(o.safety.reserve).toBe(150);
    } finally {
      amoyDown = false;
    }
  });

  it('a player file gives each deposit and withdrawal its network and explorer', async () => {
    const p = await get(`/api/admin/players/${playerId}`);
    expect(p.deposits.map((d: any) => [d.id, d.chainId])).toEqual([['d1', 97]]);
    expect(p.withdrawals.map((w: any) => w.chainId).sort((a: number, b: number) => a - b)).toEqual([97, 80002]);
    expect(p.explorer).toBe('https://testnet.bscscan.com');
    expect(p.mainChainId).toBe(97);
    expect(p.chains[97]).toMatchObject({ shortName: 'BNB Chain', explorer: 'https://testnet.bscscan.com' });
    expect(p.chains[80002]).toMatchObject({ shortName: 'Polygon', explorer: 'https://amoy.polygonscan.com', nativeSymbol: 'POL' });
  });
});

describe('money on TRON', () => {
  const NILE = 3448148188;
  const NILE_USDT = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
  const NILE_USDT_HEX = fromTron(NILE_USDT)!;
  const USDT = '0x1111111111111111111111111111111111111111' as const;
  const HOT = '0x3333333333333333333333333333333333333333' as const;
  const DEP = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B' as const;
  const DEST = '0x8888888888888888888888888888888888888888' as const;
  const STRANGER = '0x5555555555555555555555555555555555555555' as const;
  const TX = `0x${'cd'.repeat(32)}`;
  const DEP_TX = `0x${'ef'.repeat(32)}`;
  const TRONSCAN = 'https://nile.tronscan.org';
  /** The hot wallet's balances (the deposit address holds nothing). */
  const fake = (held: Record<string, bigint>, native: bigint) =>
    ({
      tokenBalance: async (token: string, owner: string) => (owner.toLowerCase() === HOT.toLowerCase() ? (held[token.toLowerCase()] ?? 0n) : 0n),
      nativeBalance: async (owner: string) => (owner.toLowerCase() === HOT.toLowerCase() ? native : 0n),
    }) as unknown as ChainClient;
  const bsc = fake({ [USDT.toLowerCase()]: 150n * 10n ** 18n }, 10n ** 17n);
  const nile = fake({ [NILE_USDT_HEX.toLowerCase()]: 20_000_000n }, 812_500_000n); // 20 USDT, 812.5 TRX (6 decimals each)
  let h: Harness;
  let playerId: string;
  const get = async (path: string) => {
    const r = await h.client().get(path, { 'x-admin-key': h.env.ADMIN_KEY! });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    h = await createHarness({
      env: {
        MONEY: 'on',
        CHAIN_ID: '97',
        DEPOSIT_ADDRESS: DEP,
        HOT_WALLET_ADDRESS: HOT,
        MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: USDT, decimals: 18 }]),
        MONEY_CHAINS: JSON.stringify([{ chainId: NILE, tokens: [{ symbol: 'USDT', address: NILE_USDT, decimals: 6 }] }]),
      },
      deps: { chain: (s) => (s.chainId === NILE ? nile : bsc) },
    });
    playerId = (await h.client().boot()).id;
    const now = h.clock.now;
    const withdrawal = (id: string, chainId: number, token: string, status: string, txHash: string | null) =>
      h.db
        .prepare(
          `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, nonce, tx_hash, created_at, updated_at)
           VALUES (?, ?, ?, 'USDT', ?, ?, 1000, '10000000', ?, ?, ?, ?, ?)`,
        )
        .bind(id, playerId, chainId, token, DEST, status, txHash ? 1 : null, txHash, now, now)
        .run();
    await withdrawal('wtron', NILE, NILE_USDT_HEX, 'review', null);
    await withdrawal('wtron-sent', NILE, NILE_USDT_HEX, 'sent', TX);
    await withdrawal('wamoy-old', 80002, '0x4444444444444444444444444444444444444444', 'done', `0x${'ab'.repeat(32)}`); // a network taken out again
    await h.db
      .prepare(
        `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, tx_hash, log_index, block_number, amount_raw,
           amount_cents, status, created_at) VALUES ('dtron', NULL, ?, 'USDT', ?, ?, ?, 0, 1, '25000000', 2500, 'unmatched', ?)`,
      )
      .bind(NILE, NILE_USDT_HEX, STRANGER, DEP_TX, now)
      .run();
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('the money report shows TRON wallets and rows with "T…" addresses, Tronscan link templates and TRX in 6 decimals', async () => {
    const r = await get('/api/admin/money');
    const tron = r.networks[1];
    expect(tron.chain).toEqual({
      id: NILE, name: 'TRON Nile 測試網', shortName: 'TRON', family: 'tron', explorer: TRONSCAN,
      explorerTx: `${TRONSCAN}/#/transaction/{txid}`, explorerAddress: `${TRONSCAN}/#/address/{address}`,
      nativeSymbol: 'TRX', nativeDecimals: 6, testnet: true,
    });
    expect(tron.wallets.hot).toEqual({ address: toTron(HOT), balances: { TRX: '812.5', USDT: '20' } });
    expect(tron.wallets.deposit).toEqual({ address: toTron(DEP), balances: { TRX: '0', USDT: '0' } });
    expect(toTron(HOT)).toMatch(/^T[1-9A-HJ-NP-Za-km-z]{33}$/);
    // BNB Chain keeps 0x addresses.
    expect(r.networks[0].wallets.hot).toEqual({ address: HOT, balances: { BNB: '0.1', USDT: '150' } });
    expect(r.waiting.map((w: any) => [w.id, w.toAddress])).toEqual([['wtron', toTron(DEST)]]);
    expect(r.inflight.map((w: any) => [w.id, w.toAddress, w.txHash])).toEqual([['wtron-sent', toTron(DEST), TX]]);
    expect(r.unmatchedDeposits.map((d: any) => [d.id, d.from, d.txHash])).toEqual([['dtron', toTron(STRANGER), DEP_TX]]);
    // A row on a network that was taken out again still knows it (and keeps 0x there).
    expect(r.recent.map((w: any) => [w.id, w.toAddress])).toEqual([['wamoy-old', DEST]]);
    expect(r.chains[80002]).toMatchObject({ shortName: 'Polygon', explorerTx: 'https://amoy.polygonscan.com/tx/{hash}' });
    expect(r.chains[NILE]).toEqual(tron.chain);

    // The dashboard's links from those templates: the transaction id without 0x, the address as given.
    expect(txUrl(tron.chain, TX)).toBe(`${TRONSCAN}/#/transaction/${'cd'.repeat(32)}`);
    expect(addrUrl(tron.chain, tron.wallets.hot.address)).toBe(`${TRONSCAN}/#/address/${toTron(HOT)}`);
    expect(txUrl(r.chain, TX)).toBe(`https://testnet.bscscan.com/tx/${TX}`);
    expect(addrUrl(r.chain, HOT)).toBe(`https://testnet.bscscan.com/address/${HOT}`);
  });

  it('the overview gives the withdrawal wallet on TRON in "T…" form with its TRX; a player file shows TRON rows as "T…"', async () => {
    const o = await get('/api/admin/overview');
    expect(o.money.hot).toMatchObject({ address: HOT, usd: 170, error: null });
    expect(o.money.hot.networks[1]).toEqual({
      chainId: NILE, name: 'TRON Nile 測試網', shortName: 'TRON', address: toTron(HOT), nativeSymbol: 'TRX', usd: 20, tokens: { TRX: '812.5', USDT: '20' }, error: null,
    });

    const p = await get(`/api/admin/players/${playerId}`);
    const byId = Object.fromEntries(p.withdrawals.map((w: any) => [w.id, w.toAddress]));
    expect(byId).toEqual({ wtron: toTron(DEST), 'wtron-sent': toTron(DEST), 'wamoy-old': DEST });
    expect(p.mainChainId).toBe(97);
    expect(p.chains[NILE]).toMatchObject({ family: 'tron', explorerTx: `${TRONSCAN}/#/transaction/{txid}`, nativeDecimals: 6 });
  });
});
