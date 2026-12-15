// Money on more than one network (MONEY_CHAINS): the settings, per-network deposit addresses and
// address books, deposits and withdrawals on another network (its own tokens, decimals, fee coin
// and chain client), requests without a network still meaning the main one, limits that count
// across networks, our own addresses on any network, and a cron lease per network.
import { privateKeyToAccount } from 'viem/accounts';
import { generatePrivateKey } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MoneySettings } from '../server/money/config';
import { moneySettings } from '../server/money/config';
import { runMoneyJobs } from '../server/money/jobs';
import type { SweepChain } from '../server/money/sweep-chain';
import { runSweepJobs } from '../server/money/sweeps';
import { depositAddressFor } from '../shared/deposit-address';
import { FakeChain, HOT } from './fake-chain';
import { createHarness, expectLedgerConsistent, row } from './helpers';
import type { Harness } from './helpers';
import { TestClient } from './helpers';

const DEP = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B' as const;
const USDT = '0x1111111111111111111111111111111111111111' as const;
const USDC = '0x2222222222222222222222222222222222222222' as const;
/** Polygon Amoy: one token, 6 decimals like the real USDT there. */
const AMOY_USDT = '0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa' as const;
/** Base Sepolia: only the shared deposit address (no deposit contracts). */
const BASE_USDC = '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB' as const;
const STRANGER = '0x5555555555555555555555555555555555555555' as const;
const FACTORY = '0x6666666666666666666666666666666666666666' as const;
const FORWARDER = '0x7777777777777777777777777777777777777777' as const;
const U18 = 10n ** 18n;
const U6 = 10n ** 6n;

const fresh = () => privateKeyToAccount(generatePrivateKey());

const MONEY_CHAINS = [
  { chainId: 80002, tokens: [{ symbol: 'USDT', address: AMOY_USDT, decimals: 6 }], depositFactory: FACTORY, depositForwarder: FORWARDER, confirmations: 2 },
  { chainId: 84532, tokens: [{ symbol: 'USDC', address: BASE_USDC, decimals: 6 }], minDeposit: 5 },
];

const MONEY_ENV = {
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: DEP,
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: USDT, decimals: 18 }, { symbol: 'USDC', address: USDC, decimals: 18 }]),
  MONEY_CONFIRMATIONS: '3',
  MONEY_MIN_WITHDRAW: '1',
  MONEY_AUTO_WITHDRAW_MAX: '50',
  MONEY_DAILY_WITHDRAW_MAX: '80',
  DEPOSIT_FACTORY: FACTORY,
  DEPOSIT_FORWARDER: FORWARDER,
  DEPOSIT_ROLLOVER: '0',
  MONEY_CHAINS: JSON.stringify(MONEY_CHAINS),
};

let h: Harness;
const chains: Record<number, FakeChain> = {};
const bsc = () => chains[97];
const amoy = () => chains[80002];
const base = () => chains[84532];

beforeAll(async () => {
  chains[97] = new FakeChain(HOT, 'bsc', 97);
  chains[80002] = new FakeChain(HOT, 'amoy', 80002);
  chains[84532] = new FakeChain(HOT, 'base', 84532);
  chains[80002].decimals.set(AMOY_USDT.toLowerCase(), 6);
  chains[84532].decimals.set(BASE_USDC.toLowerCase(), 6);
  h = await createHarness({ env: MONEY_ENV, deps: { chain: (s: MoneySettings) => chains[s.chainId] } });
});
afterAll(async () => {
  await h.dispose();
});
beforeEach(() => {
  for (const c of Object.values(chains)) Object.assign(c, { revertNext: false, failBroadcasts: 0, mine: true });
  h.clock.now += 61_000; // a fresh per-minute request window
});

async function walletClient(acct = fresh()): Promise<{ p: TestClient; id: string; address: `0x${string}` }> {
  const p = h.client();
  await p.boot();
  const n = await p.post('/api/auth/nonce', { address: acct.address, chainId: 97 });
  const v = await p.post('/api/auth/verify', { message: n.body.message, signature: await acct.signMessage({ message: n.body.message }) });
  expect(v.status).toBe(200);
  return { p, id: v.body.account.id, address: acct.address };
}

/** One cron run with the hot wallet; sleeping moves the test clock and lets blocks pass on every network. */
function cron(env: Partial<typeof MONEY_ENV> = {}) {
  return runMoneyJobs({ ...h.env, ...env, HOT_WALLET_KEY: 'unused-by-fake' }, {
    now: () => h.clock.now,
    sleep: async (ms) => {
      h.clock.now += ms;
      for (const c of Object.values(chains)) c.advance(1);
    },
    chain: (s) => chains[s.chainId],
  }, undefined, { scan: 'all' });
}

const money = async (p: TestClient) => (await p.get('/api/wallet/money')).body;
const balance = async (p: TestClient): Promise<number> => (await p.get('/api/me')).body.account.balance;
const net = (body: any, chainId: number) => body.networks.find((n: any) => n.chainId === chainId);

describe('settings', () => {
  it('publishes every network, the main one first, with its own tokens and fee coin', async () => {
    const m = (await h.client().get('/api/config')).body.config.money;
    expect(m.chainId).toBe(97); // the main network's fields stay for older clients
    expect(m.networks.map((n: any) => [n.chainId, n.key, n.shortName, n.nativeSymbol, n.personalAddresses, n.confirmations])).toEqual([
      [97, 'bsc', 'BNB Chain', 'BNB', true, 3],
      [80002, 'polygon', 'Polygon', 'POL', true, 2],
      [84532, 'base', 'Base', 'ETH', false, 20],
    ]);
    expect(m.networks.map((n: any) => n.minDeposit)).toEqual([1, 1, 5]); // Base has its own minimum
    expect(net(m, 80002)).toMatchObject({
      chainName: 'Polygon Amoy 測試網',
      explorer: 'https://amoy.polygonscan.com',
      depositAddress: DEP, // defaults to DEPOSIT_ADDRESS
      tokens: [{ symbol: 'USDT', address: AMOY_USDT, decimals: 6 }],
      testTokens: true,
      nativeFaucetUrl: expect.stringMatching(/^https:\/\//),
    });
  });

  it('turns money off rather than dropping a network that is set up wrong', () => {
    const env = { ...h.env, ...MONEY_ENV };
    const withChains = (list: unknown) => moneySettings({ ...env, MONEY_CHAINS: JSON.stringify(list) });
    expect(moneySettings(env)?.networks.map((n) => n.chainId)).toEqual([97, 80002, 84532]);
    expect(moneySettings({ ...env, MONEY_CHAINS: '' })?.networks.map((n) => n.chainId)).toEqual([97]);
    expect(moneySettings({ ...env, MONEY_CHAINS: '{oops' })).toBeNull();
    expect(withChains([{ chainId: 137, tokens: MONEY_CHAINS[0].tokens }])).toBeNull(); // a main chain in test mode
    expect(withChains([{ chainId: 12345, tokens: MONEY_CHAINS[0].tokens }])).toBeNull(); // unknown network
    expect(withChains([MONEY_CHAINS[0], MONEY_CHAINS[0]])).toBeNull(); // twice
    expect(withChains([{ chainId: 97, tokens: MONEY_CHAINS[0].tokens }])).toBeNull(); // the main one again
    expect(withChains([{ ...MONEY_CHAINS[0], depositForwarder: undefined }])).toBeNull(); // factory without forwarder
    expect(withChains([{ chainId: 80002, tokens: [] }])).toBeNull();
    expect(withChains([{ chainId: 80002, tokens: [{ symbol: 'USDT', address: 'nope', decimals: 6 }] }])).toBeNull();
    // On main networks every network names its own shared deposit address.
    const main = { ...env, MODE: 'mainnet', CHAIN_ID: '56' };
    expect(moneySettings({ ...main, MONEY_CHAINS: JSON.stringify([{ chainId: 137, tokens: MONEY_CHAINS[0].tokens }]) })).toBeNull();
    expect(moneySettings({ ...main, MONEY_CHAINS: JSON.stringify([{ chainId: 137, tokens: MONEY_CHAINS[0].tokens, depositAddress: STRANGER }]) })?.networks[1])
      .toMatchObject({ chainId: 137, depositAddress: STRANGER });
    // Limits are shared; network details are not.
    const s = moneySettings(env)!;
    const amoyS = s.networks[1];
    expect(amoyS).toMatchObject({ chainId: 80002, main: false, minWithdrawCents: s.minWithdrawCents, dailyWithdrawMaxCents: s.dailyWithdrawMaxCents });
    expect(amoyS.networks).toBe(s.networks);
    expect(s.main).toBe(true);
  });
});

describe('deposit addresses and address books per network', () => {
  it('gives the same personal address on networks with the same deposit contracts, none where there are none', async () => {
    const { p, id, address } = await walletClient();
    const m = await money(p);
    const mine = depositAddressFor(FACTORY, FORWARDER, id);
    expect(m.depositAddress).toBe(mine);
    expect(m.networks.map((n: any) => [n.chainId, n.depositAddress])).toEqual([[97, mine], [80002, mine], [84532, null]]);
    // The own wallet is usable on every network.
    for (const n of m.networks) expect(n.withdrawAddresses).toEqual([{ address, label: null, createdAt: expect.any(Number), activeAt: 0, own: true }]);
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposit_addresses WHERE account_id = ?`, id)).toEqual({ n: 2 });
  });

  it('keeps a saved withdrawal address to the network it was saved for', async () => {
    const { p } = await walletClient();
    const r = await p.post('/api/wallet/withdraw-addresses', { address: STRANGER, label: '交易所', chainId: 80002 });
    expect(r.status).toBe(200);
    expect(r.body.chainId).toBe(80002);
    expect(r.body.addresses.map((a: any) => a.address)).toContain(STRANGER);
    const m = await money(p);
    expect(net(m, 80002).withdrawAddresses.map((a: any) => a.address)).toContain(STRANGER);
    expect(net(m, 97).withdrawAddresses.map((a: any) => a.address)).not.toContain(STRANGER);
    expect(m.withdrawAddresses.map((a: any) => a.address)).not.toContain(STRANGER); // main network, as before
    // Not usable on another network.
    h.clock.now += 11 * 60_000;
    await p.adult?.();
    const w = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 1, toAddress: STRANGER });
    expect(w.status).toBe(400);
    const rm = await p.post('/api/wallet/withdraw-addresses/remove', { address: STRANGER, chainId: 97 });
    expect(rm.status).toBe(404);
    expect((await p.post('/api/wallet/withdraw-addresses/remove', { address: STRANGER, chainId: 80002 })).status).toBe(200);
  });

  it("refuses our own addresses on any network, and networks that aren't set up", async () => {
    const other = await walletClient();
    const otherAddress = (await money(other.p)).depositAddress;
    const { p } = await walletClient();
    for (const [address, chainId] of [[otherAddress, 84532], [AMOY_USDT, 97], [BASE_USDC, 80002], [FACTORY, 84532]] as const) {
      const r = await p.post('/api/wallet/withdraw-addresses', { address, chainId });
      expect(r.status, `${address} on ${chainId}`).toBe(400);
    }
    for (const chainId of [56, 137, '80002', 0]) {
      const r = await p.post('/api/wallet/withdraw-addresses', { address: STRANGER, chainId });
      expect(r.status, String(chainId)).toBe(400);
      expect(r.body.error.code).toBe('BAD_INPUT');
    }
    const bad = await p.post('/api/wallet/withdraw-addresses', { address: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', chainId: 80002 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toContain('Polygon');
  });
});

describe('deposits on another network', () => {
  it('credits a reported deposit on that network only, with its decimals and confirmations', async () => {
    const { p, id } = await walletClient();
    const addr = net(await money(p), 80002).depositAddress as `0x${string}`;
    const before = await balance(p);
    const tx = amoy().transfer(AMOY_USDT, STRANGER, addr, 12_345_678n); // 12.345678 → 12.34
    let r = await p.post('/api/wallet/deposits', { txHash: tx, chainId: 80002 });
    expect(r.body).toMatchObject({ status: 'pending', credited: [] });
    expect((await money(p)).pending).toEqual([{ chainId: 80002, txHash: tx.toLowerCase(), status: 'pending', createdAt: expect.any(Number) }]);
    amoy().advance(1); // 2 confirmations on Amoy (BSC would need 3)
    const m = await money(p); // re-checks the pending report on its own network
    expect(m.pending).toEqual([]);
    expect(m.deposits[0]).toMatchObject({ chainId: 80002, token: 'USDT', amount: 12.34, status: 'credited', txHash: tx.toLowerCase() });
    expect(await balance(p)).toBe(Math.round((before + 12.34) * 100) / 100);
    // The same transaction reported again, or on the main network (where it doesn't exist), credits nothing more.
    r = await p.post('/api/wallet/deposits', { txHash: tx, chainId: 80002 });
    expect(r.body).toMatchObject({ status: 'done' });
    r = await p.post('/api/wallet/deposits', { txHash: tx });
    expect(r.body).toMatchObject({ status: 'pending', credited: [] });
    expect(await balance(p)).toBe(Math.round((before + 12.34) * 100) / 100);
    expect(await row(h.db, `SELECT chain_id, to_address, amount_raw FROM deposits WHERE tx_hash = ?`, tx.toLowerCase())).toEqual({
      chain_id: 80002, to_address: addr, amount_raw: '12345678',
    });
    await expectLedgerConsistent(h.db, id);
  });

  it('the cron finds unreported deposits on every network with its own cursor', async () => {
    const { p } = await walletClient();
    const addr = (await money(p)).depositAddress as `0x${string}`;
    await cron(); // cursors start
    const before = await balance(p);
    amoy().transfer(AMOY_USDT, STRANGER, addr, 3n * U6);
    bsc().transfer(USDT, STRANGER, addr, 2n * U18);
    // The same address on Base has no deposit contracts there: not a deposit on Base.
    const lost = base().transfer(BASE_USDC, STRANGER, addr, 9n * U6);
    for (const c of Object.values(chains)) c.advance(5);
    const run = await cron();
    expect(run.error).toBeUndefined();
    expect(await balance(p)).toBe(Math.round((before + 5) * 100) / 100);
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposits WHERE tx_hash = ?`, lost.toLowerCase())).toEqual({ n: 0 });
    // One cursor per network, for every token and both kinds of deposit address.
    const keys = (await h.db.prepare(`SELECT key FROM chain_cursors ORDER BY key`).all<{ key: string }>()).results.map((r) => r.key);
    expect(keys).toEqual(['scan:80002', 'scan:84532', 'scan:97']);
  });

  it('an address the player saw on another network is watched here too, even before they open the page again', async () => {
    const { p, id } = await walletClient();
    const addr = (await money(p)).depositAddress as `0x${string}`;
    await cron();
    // As if the account got its address before this network was added.
    await h.db.prepare(`DELETE FROM deposit_addresses WHERE account_id = ? AND chain_id = 80002`).bind(id).run();
    const before = await balance(p);
    amoy().transfer(AMOY_USDT, STRANGER, addr, 6n * U6);
    amoy().advance(3);
    await cron();
    expect(await row(h.db, `SELECT address FROM deposit_addresses WHERE account_id = ? AND chain_id = 80002`, id)).toEqual({ address: addr });
    expect(await balance(p)).toBe(Math.round((before + 6) * 100) / 100);
  });

  it('a wallet deposit to the shared address on a network without personal addresses is credited to the sender', async () => {
    const { p, address } = await walletClient();
    const before = await balance(p);
    const tx = base().transfer(BASE_USDC, address, DEP, 4_500_000n);
    base().advance(25);
    const r = await p.post('/api/wallet/deposits', { txHash: tx, chainId: 84532 });
    expect(r.body).toMatchObject({ status: 'done', credited: [{ chainId: 84532, token: 'USDC', amount: 4.5 }] });
    expect(await balance(p)).toBe(Math.round((before + 4.5) * 100) / 100);
  });

  it('the same transaction hash and log on two networks are two deposits', async () => {
    const { p, id } = await walletClient();
    const addr = (await money(p)).depositAddress as `0x${string}`;
    await cron();
    const before = await balance(p);
    const tx = bsc().transfer(USDT, STRANGER, addr, 1n * U18);
    const log = bsc().logs.at(-1)!;
    amoy().advance(1);
    const copy = { ...log, token: AMOY_USDT, value: 1n * U6, blockNumber: amoy().head };
    amoy().logs.push(copy);
    amoy().receipts.set(tx, { status: 'success', blockNumber: copy.blockNumber, transfers: [copy] });
    for (const c of Object.values(chains)) c.advance(5);
    await cron();
    expect(await balance(p)).toBe(Math.round((before + 2) * 100) / 100);
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposits WHERE tx_hash = ? AND account_id = ?`, tx.toLowerCase(), id)).toEqual({ n: 2 });
  });
});

describe('withdrawals on another network', () => {
  async function funded(cents: number) {
    const w = await walletClient();
    const addr = (await money(w.p)).depositAddress as `0x${string}`;
    const tx = bsc().transfer(USDT, STRANGER, addr, BigInt(cents) * 10n ** 16n);
    bsc().advance(3);
    await w.p.post('/api/wallet/deposits', { txHash: tx });
    await w.p.adult?.();
    return w;
  }

  it('is paid on its own network with its token and decimals; old requests still mean the main network', async () => {
    const { p, id, address } = await funded(4_000);
    amoy().give(AMOY_USDT, HOT, 1_000n * U6);
    bsc().give(USDT, HOT, 1_000n * U18);
    const before = await balance(p);
    const [amoyPaid, bscPaid] = [amoy().paidTo(address), bsc().paidTo(address)];
    const a = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 7.5, chainId: 80002 });
    expect(a.status).toBe(200);
    expect(a.body.withdrawal).toMatchObject({ chainId: 80002, token: 'USDT', amount: 7.5, toAddress: address, status: 'queued' });
    const b = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 2 });
    expect(b.body.withdrawal).toMatchObject({ chainId: 97, status: 'queued' });
    // A token the network doesn't have.
    expect((await p.post('/api/wallet/withdrawals', { token: 'USDC', amount: 1, chainId: 80002 })).status).toBe(400);
    const run = await cron();
    expect(run).toMatchObject({ ran: true, withdrawals: 2 });
    expect(amoy().paidTo(address) - amoyPaid).toBe(7_500_000n);
    expect(bsc().paidTo(address) - bscPaid).toBe(2n * U18);
    expect(await row(h.db, `SELECT chain_id, token_address, amount_raw, status FROM withdrawals WHERE id = ?`, a.body.withdrawal.id)).toEqual({
      chain_id: 80002, token_address: AMOY_USDT, amount_raw: '7500000', status: 'done',
    });
    const list = (await money(p)).withdrawals;
    expect(list.map((w: any) => [w.chainId, w.status])).toEqual(expect.arrayContaining([[80002, 'done'], [97, 'done']]));
    expect(await balance(p)).toBe(Math.round((before - 9.5) * 100) / 100);
    await expectLedgerConsistent(h.db, id);
  });

  it('the automatic daily limit counts every network together', async () => {
    const { p } = await funded(10_000);
    amoy().give(AMOY_USDT, HOT, 1_000n * U6);
    bsc().give(USDT, HOT, 1_000n * U18);
    const a = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 45 });
    const b = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 45, chainId: 80002 });
    expect(a.body.withdrawal.status).toBe('queued');
    expect(b.body.withdrawal.status).toBe('review'); // 90 > 80 across both networks
  });

  it('a withdrawal on a network that was taken out can be rejected (refunded) but not approved', async () => {
    const { p } = await funded(10_000);
    const r = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 60, chainId: 80002 });
    expect(r.body.withdrawal.status).toBe('review');
    const before = await balance(p);
    const admin = new TestClient(h.app, { ...h.env, MONEY_CHAINS: JSON.stringify([MONEY_CHAINS[1]]) }, '10.77.0.1');
    const key = { 'x-admin-key': h.env.ADMIN_KEY! };
    const a = await admin.post(`/api/admin/withdrawals/${r.body.withdrawal.id}/approve`, {}, key);
    expect(a.status).toBe(409);
    expect(await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, r.body.withdrawal.id)).toEqual({ status: 'review' });
    expect((await admin.post(`/api/admin/withdrawals/${r.body.withdrawal.id}/reject`, { reason: '網路停用' }, key)).status).toBe(200);
    expect(await balance(p)).toBe(Math.round((before + 60) * 100) / 100);
  });

  it('a payout that succeeds on chain but moves nothing goes to review instead of being marked paid', async () => {
    const { p, address } = await funded(1_000);
    amoy().give(AMOY_USDT, HOT, 1_000n * U6);
    const r = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 2, chainId: 80002 });
    const paid = amoy().paidTo(address);
    amoy().silentNext = true;
    await cron();
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, r.body.withdrawal.id)).toEqual({
      status: 'review', reason: '鏈上交易成功，但看不到這筆轉帳，請到區塊瀏覽器確認後再決定',
    });
    expect(amoy().paidTo(address)).toBe(paid);
  });

  it("waits for the network's own fee coin", async () => {
    const { p } = await funded(1_000);
    amoy().give(AMOY_USDT, HOT, 1_000n * U6);
    amoy().native.set(HOT.toLowerCase(), 10n ** 15n); // 0.001 POL, below what paying needs there
    const r = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 3, chainId: 80002 });
    await cron();
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, r.body.withdrawal.id)).toEqual({
      status: 'queued', reason: '出款錢包的手續費（POL）不夠，補足後會自動繼續',
    });
    amoy().native.delete(HOT.toLowerCase());
    await cron();
    expect(await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, r.body.withdrawal.id)).toEqual({ status: 'done' });
  });
});

describe('checking a network before money moves', () => {
  it('credits nothing on a network whose token decimals or chain id differ from the settings, and nothing else stops', async () => {
    const { p } = await walletClient();
    const addr = (await money(p)).depositAddress as `0x${string}`;
    await cron();
    const before = await balance(p);
    h.clock.now += 11 * 60_000; // a passed check is trusted for 10 minutes
    amoy().decimals.set(AMOY_USDT.toLowerCase(), 18); // the settings say 6: 1e12 raw would be 1,000,000 USDT
    const tx = amoy().transfer(AMOY_USDT, STRANGER, addr, 10n ** 12n);
    bsc().transfer(USDT, STRANGER, addr, 1n * U18);
    for (const c of Object.values(chains)) c.advance(5);
    let run = await cron();
    expect(run.error).toContain('network check');
    expect(await balance(p)).toBe(Math.round((before + 1) * 100) / 100); // BSC still credited
    expect((await p.post('/api/wallet/deposits', { txHash: tx, chainId: 80002 })).body).toMatchObject({ status: 'pending', credited: [] });
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposits WHERE tx_hash = ?`, tx.toLowerCase())).toEqual({ n: 0 });
    // A node of another chain behind the configured RPC: same.
    amoy().decimals.set(AMOY_USDT.toLowerCase(), 6);
    amoy().id = 1;
    h.clock.now += 11 * 60_000;
    run = await cron();
    expect(run.error).toContain('network check');
    amoy().id = 80002;
    run = await cron();
    expect(run.error).toBeUndefined();
    expect(await balance(p)).toBe(Math.round((before + 1 + 1_000_000) * 100) / 100); // the real 6-decimal amount
  });

  it("doesn't use deposit contracts that compute other addresses", async () => {
    await cron();
    amoy().forwarders.set(FACTORY.toLowerCase(), STRANGER);
    h.clock.now += 11 * 60_000;
    const run = await cron();
    expect(run.error).toContain('deposit factory');
    amoy().forwarders.clear();
    expect((await cron()).error).toBeUndefined();
  });

  it('sends a queued withdrawal to review when its amount no longer matches the token decimals', async () => {
    const { p } = await walletClient();
    const addr = (await money(p)).depositAddress as `0x${string}`;
    const tx = bsc().transfer(USDT, STRANGER, addr, 20n * U18);
    bsc().advance(3);
    await p.post('/api/wallet/deposits', { txHash: tx });
    amoy().give(AMOY_USDT, HOT, 1_000n * U6);
    const r = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 5, chainId: 80002 });
    await h.db.prepare(`UPDATE withdrawals SET amount_raw = '5000000000000000000' WHERE id = ?`).bind(r.body.withdrawal.id).run();
    await cron();
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, r.body.withdrawal.id)).toEqual({
      status: 'review', reason: '金額和這個幣的小數位數對不上，請人工確認',
    });
  });

  it('keeps following a withdrawal already on its way on a network that was taken out; queued ones there go to review', async () => {
    const { p, address } = await walletClient();
    const addr = (await money(p)).depositAddress as `0x${string}`;
    const tx = bsc().transfer(USDT, STRANGER, addr, 20n * U18);
    bsc().advance(3);
    await p.post('/api/wallet/deposits', { txHash: tx });
    amoy().give(AMOY_USDT, HOT, 1_000n * U6);
    const a = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 4, chainId: 80002 });
    amoy().mine = false; // sent, not mined yet
    await cron();
    expect(await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, a.body.withdrawal.id)).toEqual({ status: 'sent' });
    const b = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 3, chainId: 80002 });
    // Polygon is taken out of the settings.
    const without = { MONEY_CHAINS: JSON.stringify([MONEY_CHAINS[1]]) };
    const paid = amoy().paidTo(address);
    amoy().mine = true;
    amoy().mineTx(amoy().broadcasts.at(-1)!);
    amoy().advance(40); // the built-in confirmations for Polygon (30), not the 2 it had in the settings
    const run = await cron(without);
    expect(run.error).toBeUndefined();
    expect(await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, a.body.withdrawal.id)).toEqual({ status: 'done' });
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, b.body.withdrawal.id)).toEqual({
      status: 'review', reason: '這個幣已經不在出款清單',
    });
    expect(amoy().paidTo(address) - paid).toBe(4n * U6); // b was never paid
  });
});

describe('cron per network', () => {
  it('a network whose run is still going does not hold up the others', async () => {
    const { p } = await walletClient();
    const addr = (await money(p)).depositAddress as `0x${string}`;
    await cron();
    const before = await balance(p);
    // The main network's lease is taken (a run still going there).
    await h.db.prepare(`INSERT INTO leases (name, holder, until) VALUES ('money-cron', 'other', ?) ON CONFLICT(name) DO UPDATE SET holder = 'other', until = excluded.until`)
      .bind(h.clock.now + 60_000).run();
    amoy().transfer(AMOY_USDT, STRANGER, addr, 2n * U6);
    amoy().advance(3);
    const run = await cron();
    expect(run).toMatchObject({ ran: true, deposits: 1 });
    expect(await balance(p)).toBe(Math.round((before + 2) * 100) / 100);
    await h.db.prepare(`UPDATE leases SET until = 0 WHERE name = 'money-cron'`).run();
    // With nothing to pay, no run needs the lease; with a withdrawal waiting, one run at a time pays it
    // (test/d1-writes.test.ts holds a run inside the lease to see the other one turned away).
    const [x, y] = await Promise.all([cron(), cron()]);
    expect([x.ran, y.ran]).toEqual([true, true]);
    bsc().give(USDT, HOT, 100n * U18);
    expect((await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 1 })).status).toBe(200);
    const sentBefore = bsc().broadcasts.length;
    const [u, v] = await Promise.all([cron(), cron()]);
    // Exactly one of them paid it (the other either found the lease taken or nothing left to pay).
    expect(u.withdrawals + v.withdrawals).toBe(1);
    expect(bsc().broadcasts.length - sentBefore).toBe(1);
  });

  it('sweeps every network that has deposit contracts, each under its own lease', async () => {
    const seen: number[] = [];
    const stub = (s: MoneySettings): SweepChain => {
      seen.push(s.chainId);
      return {
        sweeperAddress: () => '0x9162e4F79C0f80a3415bD397c0e8BeFA7c48c79e',
        blockNumber: async () => 1,
        tokenBalance: async () => 0n,
        nativeBalance: async () => 10n ** 18n,
        nonce: async () => 0,
        superseded: async () => false,
        estimateSweep: async () => ({ gas: 1n, gasPrice: 1n }),
        signSweep: async () => { throw new Error('nothing to sweep'); },
        receipt: async () => null,
        broadcast: async () => {},
      };
    };
    const r = await runSweepJobs({ ...h.env, SWEEP_KEY: 'unused-by-fake' }, { now: () => h.clock.now, sleep: async () => {}, sweepChain: stub });
    expect(r).toMatchObject({ ran: true, swept: 0 });
    expect(r.error).toBeUndefined();
    expect(seen.sort((a, b) => a - b)).toEqual([97, 80002]);
    // Personal deposits whose address turned out empty are marked swept on their own network.
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposits WHERE status = 'credited' AND to_address IS NOT NULL AND swept_at IS NULL`)).toEqual({ n: 0 });
  });
});
