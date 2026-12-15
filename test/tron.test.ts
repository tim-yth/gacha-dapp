// Money on TRON (family 'tron') against fake networks: settings in "T…" form, addresses shown and typed
// as "T…" while the money code keeps 0x hex, TVM deposit addresses, 6-decimal USDT, no signed-in-wallet
// shortcut (wallets keep TRON under another key), and the network check.
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MoneySettings } from '../server/money/config';
import { moneySettings } from '../server/money/config';
import { runMoneyJobs } from '../server/money/jobs';
import { fromTron, toTron, tronDepositAddressFor } from '../shared/tron';
import { FakeChain, HOT } from './fake-chain';
import { createHarness, expectLedgerConsistent, row } from './helpers';
import type { Harness, TestClient } from './helpers';

const NILE = 3448148188;
const DEP = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B' as const;
const USDT = '0x1111111111111111111111111111111111111111' as const;
const NILE_USDT = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
const NILE_USDT_HEX = fromTron(NILE_USDT)!;
const FACTORY = '0x6666666666666666666666666666666666666666' as const;
const FORWARDER = '0x7777777777777777777777777777777777777777' as const;
const TRON_FACTORY = '0x8888888888888888888888888888888888888888' as const;
const STRANGER = '0x5555555555555555555555555555555555555555' as const;
const U6 = 10n ** 6n;

const MONEY_ENV = {
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: DEP,
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: USDT, decimals: 18 }]),
  MONEY_CONFIRMATIONS: '3',
  MONEY_MIN_WITHDRAW: '1',
  MONEY_AUTO_WITHDRAW_MAX: '50',
  MONEY_DAILY_WITHDRAW_MAX: '80',
  DEPOSIT_FACTORY: FACTORY,
  DEPOSIT_FORWARDER: FORWARDER,
  DEPOSIT_ROLLOVER: '0',
  WITHDRAW_ADDRESS_DELAY_MINUTES: '10',
  MONEY_CHAINS: JSON.stringify([
    { chainId: NILE, tokens: [{ symbol: 'USDT', address: NILE_USDT, decimals: 6 }], depositFactory: toTron(TRON_FACTORY), depositForwarder: toTron(FORWARDER), confirmations: 2 },
  ]),
};

let h: Harness;
const bsc = new FakeChain(HOT, 'bsc', 97);
const nile = new FakeChain(HOT, 'nile', NILE);
nile.decimals.set(NILE_USDT_HEX.toLowerCase(), 6);
nile.create2Prefix = '0x41';
nile.native.set(HOT.toLowerCase(), 1_000n * U6); // 1,000 TRX

beforeAll(async () => {
  h = await createHarness({ env: MONEY_ENV, deps: { chain: (s: MoneySettings) => (s.chainId === NILE ? nile : bsc) } });
});
afterAll(async () => {
  await h.dispose();
});
beforeEach(() => {
  h.clock.now += 61_000;
});

async function walletClient(): Promise<{ p: TestClient; id: string; address: `0x${string}` }> {
  const acct = privateKeyToAccount(generatePrivateKey());
  const p = h.client();
  await p.boot();
  const n = await p.post('/api/auth/nonce', { address: acct.address, chainId: 97 });
  const v = await p.post('/api/auth/verify', { message: n.body.message, signature: await acct.signMessage({ message: n.body.message }) });
  expect(v.status).toBe(200);
  return { p, id: v.body.account.id, address: acct.address };
}

function cron() {
  return runMoneyJobs({ ...h.env, HOT_WALLET_KEY: 'unused-by-fake' }, {
    now: () => h.clock.now,
    sleep: async (ms) => {
      h.clock.now += ms;
      bsc.advance(1);
      nile.advance(1);
    },
    chain: (s) => (s.chainId === NILE ? nile : bsc),
  }, undefined, { scan: 'all' });
}

const money = async (p: TestClient) => (await p.get('/api/wallet/money')).body;
const balance = async (p: TestClient): Promise<number> => (await p.get('/api/me')).body.account.balance;
const tron = (body: any) => body.networks.find((n: any) => n.chainId === NILE);

describe('TRON settings', () => {
  it('reads "T…" addresses from MONEY_CHAINS and publishes them in that form, with TRON links and TRX', async () => {
    const s = moneySettings({ ...h.env })!;
    const n = s.networks[1];
    expect(n).toMatchObject({ family: 'tron', chainId: NILE, nativeSymbol: 'TRX', nativeDecimals: 6, depositFactory: TRON_FACTORY, depositForwarder: FORWARDER });
    expect(n.tokens).toEqual([{ symbol: 'USDT', address: NILE_USDT_HEX, decimals: 6 }]);
    const m = (await h.client().get('/api/config')).body.config.money;
    expect(tron(m)).toMatchObject({
      family: 'tron',
      shortName: 'TRON',
      chainName: 'TRON Nile 測試網',
      nativeSymbol: 'TRX',
      nativeDecimals: 6,
      depositAddress: toTron(DEP),
      tokens: [{ symbol: 'USDT', address: NILE_USDT, decimals: 6 }],
      explorerTx: 'https://nile.tronscan.org/#/transaction/{txid}',
      explorerAddress: 'https://nile.tronscan.org/#/address/{address}',
    });
    // 0x addresses on a TRON network, or TRON as the main network: money stays off.
    const bad = (chains: unknown, extra = {}) => moneySettings({ ...h.env, MONEY_CHAINS: JSON.stringify(chains), ...extra });
    expect(bad([{ chainId: NILE, tokens: [{ symbol: 'USDT', address: NILE_USDT_HEX, decimals: 6 }] }])).toBeNull();
    expect(moneySettings({ ...h.env, CHAIN_ID: String(NILE) })).toBeNull();
  });
});

describe('TRON deposit addresses and address book', () => {
  it('gives each account a TVM deposit address shown as "T…", and no signed-in-wallet shortcut', async () => {
    const { p, id, address } = await walletClient();
    const m = await money(p);
    const hex = tronDepositAddressFor(TRON_FACTORY, FORWARDER, id);
    expect(tron(m).depositAddress).toBe(toTron(hex));
    expect(await row(h.db, `SELECT address FROM deposit_addresses WHERE account_id = ? AND chain_id = ?`, id, NILE)).toEqual({ address: hex });
    expect(tron(m).withdrawAddresses).toEqual([]); // the wallet's 0x account isn't its TRON account
    expect(m.networks[0].withdrawAddresses.map((a: any) => a.address)).toEqual([address]);
  });

  it('takes "T…" withdrawal addresses on TRON and refuses 0x ones there (and the other way round)', async () => {
    const { p } = await walletClient();
    const target = toTron(STRANGER);
    let r = await p.post('/api/wallet/withdraw-addresses', { address: target, chainId: NILE });
    expect(r.status).toBe(200);
    expect(r.body.addresses).toEqual([expect.objectContaining({ address: target, own: false })]);
    r = await p.post('/api/wallet/withdraw-addresses', { address: STRANGER, chainId: NILE });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toContain('T');
    expect((await p.post('/api/wallet/withdraw-addresses', { address: target })).status).toBe(400); // T… on BNB Chain
    // Withdrawing on TRON needs a saved address: there is no default.
    expect((await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 1, chainId: NILE })).status).toBe(400);
  });

  it('is given out only when the player opens the money page, not back-filled by the cron like the EVM ones', async () => {
    const { p, id } = await walletClient();
    await money(p);
    await h.db.prepare(`DELETE FROM deposit_addresses WHERE account_id = ? AND chain_id = ?`).bind(id, NILE).run();
    await cron();
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposit_addresses WHERE account_id = ? AND chain_id = ?`, id, NILE)).toEqual({ n: 0 });
    await money(p);
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposit_addresses WHERE account_id = ? AND chain_id = ?`, id, NILE)).toEqual({ n: 1 });
  });

  it("refuses another account's TRON deposit address as a withdrawal address", async () => {
    const other = await walletClient();
    const theirs = tron(await money(other.p)).depositAddress;
    const { p } = await walletClient();
    expect((await p.post('/api/wallet/withdraw-addresses', { address: theirs, chainId: NILE })).status).toBe(400);
  });
});

describe('TRON deposits and withdrawals', () => {
  it('credits USDT (6 decimals) sent to the TRON deposit address, and pays a withdrawal to a saved "T…" address', async () => {
    const { p, id } = await walletClient();
    const addr = fromTron(tron(await money(p)).depositAddress)!;
    await cron();
    const before = await balance(p);
    nile.transfer(NILE_USDT_HEX, STRANGER, addr, 25_500_000n); // 25.50 from an exchange
    nile.advance(3);
    const run = await cron();
    expect(run.error).toBeUndefined();
    expect(await balance(p)).toBe(Math.round((before + 25.5) * 100) / 100);
    expect((await money(p)).deposits[0]).toMatchObject({ chainId: NILE, token: 'USDT', amount: 25.5, status: 'credited' });

    const target = toTron(STRANGER);
    await p.post('/api/wallet/withdraw-addresses', { address: target, chainId: NILE });
    h.clock.now += 11 * 60_000;
    nile.give(NILE_USDT_HEX, HOT, 1_000n * U6);
    const paid = nile.paidTo(STRANGER);
    const w = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 10, toAddress: target, chainId: NILE });
    expect(w.status).toBe(200);
    expect(w.body.withdrawal).toMatchObject({ chainId: NILE, toAddress: target, status: 'queued' });
    await cron();
    expect(nile.paidTo(STRANGER) - paid).toBe(10n * U6);
    expect(await row(h.db, `SELECT to_address, amount_raw, status FROM withdrawals WHERE id = ?`, w.body.withdrawal.id)).toEqual({
      to_address: STRANGER, amount_raw: '10000000', status: 'done',
    });
    expect((await money(p)).withdrawals[0]).toMatchObject({ chainId: NILE, toAddress: target, status: 'done' });
    await expectLedgerConsistent(h.db, id);
  });

  it('a TRON factory computing EVM-style addresses fails the network check', async () => {
    nile.create2Prefix = '0xff';
    h.clock.now += 11 * 60_000; // a passed check is trusted for 10 minutes
    const run = await cron();
    expect(run.error).toContain('deposit factory');
    nile.create2Prefix = '0x41';
    expect((await cron()).error).toBeUndefined();
  });
});
