// On-chain money end to end against a fake chain: deposits (reported and scanned),
// withdrawals (limits, review, paying, refunds, retries), the cron lease, and the ledger.
import { keccak256, toHex } from 'viem';
import type { Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ChainClient, TransferLog, TxReceipt } from '../server/money/chain';
import { moneySettings } from '../server/money/config';
import { runMoneyJobs } from '../server/money/jobs';
import { createHarness, expectLedgerConsistent, row } from './helpers';
import type { Harness, TestClient } from './helpers';

const DEP = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B' as const;
const USDT = '0x1111111111111111111111111111111111111111' as const;
const USDC = '0x2222222222222222222222222222222222222222' as const;
const HOT = '0x3333333333333333333333333333333333333333' as const;
const U = 10n ** 18n;

const alice = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const bob = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const carol = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');
/** A wallet with no history (daily limits and request windows start empty). */
const fresh = () => privateKeyToAccount(generatePrivateKey());

interface SignedTx { token: `0x${string}`; to: `0x${string}`; value: bigint; nonce: number; hash: Hex }

class FakeChain implements ChainClient {
  head = 1_000;
  /** Each blockNumber() call moves the chain on by one block (time passes). */
  autoAdvance = false;
  receipts = new Map<string, TxReceipt>();
  logs: TransferLog[] = [];
  balances = new Map<string, bigint>();
  native = new Map<string, bigint>();
  minedNonce = 0;
  signed = new Map<string, SignedTx>();
  broadcasts: Hex[] = [];
  /** Throw on the next n broadcasts (node down). */
  failBroadcasts = 0;
  /** Mine broadcasts right away; false = they sit in the mempool. */
  mine = true;
  /** Make the next mined withdrawal revert. */
  revertNext = false;
  hot: `0x${string}` | null = HOT;
  private seq = 0;

  key(token: string, owner: string) {
    return `${token.toLowerCase()}:${owner.toLowerCase()}`;
  }
  give(token: `0x${string}`, owner: `0x${string}`, value: bigint) {
    this.balances.set(this.key(token, owner), (this.balances.get(this.key(token, owner)) ?? 0n) + value);
  }
  advance(n: number) {
    this.head += n;
  }
  /** A player's transfer, mined in the next block. */
  transfer(token: `0x${string}`, from: `0x${string}`, to: `0x${string}`, value: bigint, status: 'success' | 'reverted' = 'success'): Hex {
    const txHash = keccak256(toHex(`tx-${++this.seq}`));
    const blockNumber = ++this.head;
    const log: TransferLog = { token, from, to, value, txHash, logIndex: 0, blockNumber };
    this.receipts.set(txHash, { status, blockNumber, transfers: status === 'success' ? [log] : [] });
    if (status === 'success') this.logs.push(log);
    return txHash;
  }

  async blockNumber() {
    if (this.autoAdvance) this.head++;
    return this.head;
  }
  async receipt(h: Hex) {
    return this.receipts.get(h) ?? null;
  }
  async transfersTo(token: `0x${string}`, to: `0x${string}`, fromBlock: number, toBlock: number) {
    return this.logs.filter((l) => l.token.toLowerCase() === token.toLowerCase() && l.to.toLowerCase() === to.toLowerCase() && l.blockNumber >= fromBlock && l.blockNumber <= toBlock);
  }
  async tokenBalance(token: `0x${string}`, owner: `0x${string}`) {
    return this.balances.get(this.key(token, owner)) ?? 0n;
  }
  async nativeBalance(owner: `0x${string}`) {
    return this.native.get(owner.toLowerCase()) ?? 10n ** 17n;
  }
  hotAddress() {
    return this.hot;
  }
  async nonce() {
    return this.minedNonce;
  }
  async signTransfer(token: `0x${string}`, to: `0x${string}`, value: bigint, nonce: number) {
    const hash = keccak256(toHex(`w-${token}-${to}-${value}-${nonce}`));
    const raw = toHex(`raw:${hash}`) as Hex;
    this.signed.set(raw, { token, to, value, nonce, hash });
    return { raw, hash };
  }
  async broadcast(raw: Hex) {
    if (this.failBroadcasts > 0) {
      this.failBroadcasts--;
      throw new Error('node unavailable');
    }
    this.broadcasts.push(raw);
    if (this.mine) this.mineTx(raw);
  }
  mineTx(raw: Hex) {
    const tx = this.signed.get(raw)!;
    if (this.receipts.has(tx.hash) || tx.nonce !== this.minedNonce) return; // already mined / nonce gone
    this.minedNonce++;
    const blockNumber = ++this.head;
    if (this.revertNext) {
      this.revertNext = false;
      this.receipts.set(tx.hash, { status: 'reverted', blockNumber, transfers: [] });
      return;
    }
    const from = this.hot!;
    if ((this.balances.get(this.key(tx.token, from)) ?? 0n) < tx.value) throw new Error('fake chain: hot wallet overdrawn');
    this.give(tx.token, from, -tx.value);
    this.give(tx.token, tx.to, tx.value);
    const log: TransferLog = { token: tx.token, from, to: tx.to, value: tx.value, txHash: tx.hash, logIndex: 0, blockNumber };
    this.receipts.set(tx.hash, { status: 'success', blockNumber, transfers: [log] });
    this.logs.push(log);
  }
  /** Tokens that left the hot wallet. */
  paidTo(owner: string) {
    return this.logs.filter((l) => l.from === HOT && l.to.toLowerCase() === owner.toLowerCase()).reduce((s, l) => s + l.value, 0n);
  }
}

let h: Harness;
let chain: FakeChain;
const MONEY_ENV = {
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: DEP,
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: USDT, decimals: 18 }, { symbol: 'USDC', address: USDC, decimals: 18 }]),
  MONEY_CONFIRMATIONS: '3',
  MONEY_MIN_WITHDRAW: '1',
  MONEY_AUTO_WITHDRAW_MAX: '50',
  MONEY_DAILY_WITHDRAW_MAX: '80',
};

beforeAll(async () => {
  chain = new FakeChain();
  h = await createHarness({ env: MONEY_ENV, deps: { chain: () => chain } });
});
afterAll(async () => {
  await h.dispose();
});

async function walletClient(acct: typeof alice): Promise<{ p: TestClient; id: string }> {
  const p = h.client();
  await p.boot();
  const n = await p.post('/api/auth/nonce', { address: acct.address, chainId: 97 });
  const v = await p.post('/api/auth/verify', { message: n.body.message, signature: await acct.signMessage({ message: n.body.message }) });
  expect(v.status).toBe(200);
  return { p, id: v.body.account.id };
}

/** One cron run with the hot wallet; sleeping moves the test clock and lets blocks pass. */
function cron() {
  return runMoneyJobs({ ...h.env, HOT_WALLET_KEY: 'unused-by-fake' }, {
    now: () => h.clock.now,
    sleep: async (ms) => {
      h.clock.now += ms;
      chain.advance(1);
    },
    chain: () => chain,
  });
}

async function balance(p: TestClient): Promise<number> {
  return (await p.get('/api/me')).body.account.balance;
}

describe('money config', () => {
  it('publishes the deposit settings, without the hot wallet', async () => {
    const r = await h.client().get('/api/config');
    expect(r.body.config.money).toEqual({
      chainId: 97,
      chainName: 'BNB Smart Chain 測試網',
      explorer: 'https://testnet.bscscan.com',
      depositAddress: DEP,
      tokens: [{ symbol: 'USDT', address: USDT, decimals: 18 }, { symbol: 'USDC', address: USDC, decimals: 18 }],
      confirmations: 3,
      minDeposit: 1,
      minWithdraw: 1,
      autoWithdrawMax: 50,
      dailyWithdrawMax: 80,
      testTokens: true,
    });
  });

  it('stays off when the chain and MODE disagree (a main chain needs MODE=mainnet spelled out)', () => {
    const env = { ...h.env, ...MONEY_ENV };
    expect(moneySettings({ ...env, CHAIN_ID: '56' })).toBeNull();
    expect(moneySettings({ ...env, CHAIN_ID: '56', MODE: 'testnet' })).toBeNull();
    expect(moneySettings({ ...env, CHAIN_ID: '56', MODE: 'mainnet' })?.chainId).toBe(56);
    expect(moneySettings({ ...env, CHAIN_ID: '97', MODE: 'mainnet' })).toBeNull();
    expect(moneySettings({ ...env, CHAIN_ID: '97', MODE: undefined })?.chainId).toBe(97);
  });
});

describe('deposits', () => {
  it('credits a reported deposit once it has enough confirmations, exactly once', async () => {
    const { p, id } = await walletClient(alice);
    const before = await balance(p);
    const tx = chain.transfer(USDT, alice.address, DEP, 25n * U + 5n * 10n ** 17n + 123n); // 25.50 and dust
    const r = await p.post('/api/wallet/deposits', { txHash: tx });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('pending'); // 1 confirmation of 3
    expect(r.body.credited).toEqual([]);
    let m = await p.get('/api/wallet/money');
    expect(m.body.allowed).toBe(true);
    expect(m.body.pending.map((x: any) => x.txHash)).toEqual([tx.toLowerCase()]);
    chain.advance(2);
    m = await p.get('/api/wallet/money'); // re-checks pending reports
    expect(m.body.pending).toEqual([]);
    expect(m.body.deposits).toMatchObject([{ token: 'USDT', amount: 25.5, txHash: tx.toLowerCase(), status: 'credited' }]);
    expect(m.body.balance).toBe(Math.round((before + 25.5) * 100) / 100);
    // reported again, scanned by the cron: still once
    expect((await p.post('/api/wallet/deposits', { txHash: tx })).body).toMatchObject({ status: 'done', credited: [{ amount: 25.5 }] });
    await cron(); // first run only sets the scan cursor
    chain.advance(5);
    await cron();
    expect(await balance(p)).toBe(m.body.balance);
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposits WHERE tx_hash = ?`, tx.toLowerCase())).toEqual({ n: 1 });
    expect(await row(h.db, `SELECT kind, amount_cents, ref FROM ledger WHERE account_id = ? ORDER BY rowid DESC LIMIT 1`, id)).toMatchObject({ kind: 'deposit', amount_cents: 2550 });
    await expectLedgerConsistent(h.db, id);
  });

  it('credits whoever sent the money, not whoever reported it; failed transactions credit nothing', async () => {
    const a = await walletClient(alice);
    const b = await walletClient(bob);
    const [aBefore, bBefore] = [await balance(a.p), await balance(b.p)];
    const tx = chain.transfer(USDC, alice.address, DEP, 4n * U);
    chain.advance(3);
    expect((await b.p.post('/api/wallet/deposits', { txHash: tx })).body).toMatchObject({ status: 'done', credited: [] });
    expect(await balance(a.p)).toBe(aBefore + 4);
    expect(await balance(b.p)).toBe(bBefore);
    const bad = chain.transfer(USDT, bob.address, DEP, 9n * U, 'reverted');
    chain.advance(3);
    expect((await b.p.post('/api/wallet/deposits', { txHash: bad })).body.status).toBe('failed');
    expect(await balance(b.p)).toBe(bBefore);
    // other tokens, other recipients: ignored
    const other = chain.transfer('0x4444444444444444444444444444444444444444', bob.address, DEP, 9n * U);
    chain.advance(3);
    expect((await b.p.post('/api/wallet/deposits', { txHash: other })).body).toMatchObject({ status: 'done', credited: [] });
    expect(await balance(b.p)).toBe(bBefore);
  });

  it('finds deposits nobody reported, and holds money from unknown senders', async () => {
    const { p, id } = await walletClient(carol);
    const before = await balance(p);
    await cron();
    chain.transfer(USDT, carol.address, DEP, 7n * U);
    const stranger = chain.transfer(USDT, '0x5555555555555555555555555555555555555555', DEP, 3n * U);
    chain.advance(3);
    await cron();
    expect(await balance(p)).toBe(before + 7);
    expect(await row(h.db, `SELECT status, account_id, amount_cents FROM deposits WHERE tx_hash = ?`, stranger.toLowerCase())).toEqual({
      status: 'unmatched', account_id: null, amount_cents: 300,
    });
    const report = await h.client().get('/api/admin/money', { 'x-admin-key': 'test-admin-key-0123456789' });
    expect(report.body.unmatchedDeposits.some((d: any) => d.txHash === stranger.toLowerCase() && d.amount === 3)).toBe(true);
    await expectLedgerConsistent(h.db, id);
  });

  it('needs a wallet account (and the allow list when there is one)', async () => {
    const g = h.client();
    await g.boot();
    const tx = chain.transfer(USDT, alice.address, DEP, U);
    expect((await g.post('/api/wallet/deposits', { txHash: tx })).status).toBe(403);
    expect((await g.get('/api/wallet/money')).body.allowed).toBe(false);
    expect((await g.post('/api/wallet/withdrawals', { token: 'USDT', amount: 1 })).status).toBe(403);
    const { p } = await walletClient(bob);
    expect((await p.post('/api/wallet/deposits', { txHash: 'nope' })).status).toBe(400);
    h.env.MONEY_ALLOWLIST = alice.address.toLowerCase();
    try {
      expect((await p.post('/api/wallet/deposits', { txHash: tx })).status).toBe(403);
      expect((await p.get('/api/wallet/money')).body.allowed).toBe(false);
    } finally {
      delete h.env.MONEY_ALLOWLIST;
    }
  });
});

describe('withdrawals', () => {
  beforeEach(() => {
    Object.assign(chain, { revertNext: false, failBroadcasts: 0, mine: true });
  });

  async function funded(acct: typeof alice, amount: bigint) {
    h.clock.now += 61_000; // a fresh per-minute request window
    const w = await walletClient(acct);
    const tx = chain.transfer(USDT, acct.address, DEP, amount);
    chain.advance(3);
    await w.p.post('/api/wallet/deposits', { txHash: tx });
    return w;
  }

  it('pays a small withdrawal to the wallet automatically', async () => {
    const { p, id } = await funded(alice, 20n * U);
    chain.give(USDT, HOT, 1_000n * U);
    const before = await balance(p);
    const paidBefore = chain.paidTo(alice.address);
    const r = await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 12.34 });
    expect(r.status).toBe(200);
    expect(r.body.withdrawal).toMatchObject({ token: 'USDT', amount: 12.34, toAddress: alice.address, status: 'queued', txHash: null });
    expect(r.body.balance).toBe(Math.round((before - 12.34) * 100) / 100);
    const run = await cron();
    expect(run).toMatchObject({ ran: true, withdrawals: 1 });
    const w = (await p.get('/api/wallet/money')).body.withdrawals[0];
    expect(w).toMatchObject({ id: r.body.withdrawal.id, status: 'done' });
    expect(w.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(chain.paidTo(alice.address) - paidBefore).toBe(1234n * 10n ** 16n);
    await expectLedgerConsistent(h.db, id);
  });

  it('validates amounts and balance', async () => {
    const { p } = await walletClient(bob);
    const bal = await balance(p);
    expect((await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 0.5 })).body.error.code).toBe('LIMIT');
    expect((await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 1.005 })).status).toBe(400);
    expect((await p.post('/api/wallet/withdrawals', { token: 'DOGE', amount: 2 })).status).toBe(400);
    expect((await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: bal + 1 })).body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balance(p)).toBe(bal);
  });

  it('sends large ones and ones over the daily limit to review; approve pays, reject refunds', async () => {
    const { p, id } = await funded(bob, 200n * U);
    chain.give(USDT, HOT, 1_000n * U);
    const start = await balance(p);
    const big = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 60 })).body.withdrawal;
    expect(big.status).toBe('review');
    const a = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 45 })).body.withdrawal;
    expect(a.status).toBe('queued');
    const b = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 40 })).body.withdrawal;
    expect(b.status).toBe('review'); // 45 + 40 > 80 paid automatically in 24 h (the one in review doesn't count)
    await cron();
    const admin = { 'x-admin-key': 'test-admin-key-0123456789' };
    const report = (await h.client().get('/api/admin/money', admin)).body;
    expect(report.waiting.map((w: any) => [w.id, w.status, w.reason])).toEqual([
      [big.id, 'review', '超過自動出款金額'],
      [b.id, 'review', '超過每日自動出款額度'],
    ]);
    expect((await h.client().post(`/api/admin/withdrawals/${big.id}/approve`, {})).status).toBe(403); // no key
    expect((await h.client().post(`/api/admin/withdrawals/${big.id}/approve`, {}, admin)).status).toBe(200);
    expect((await h.client().post(`/api/admin/withdrawals/${b.id}/reject`, { reason: '測試' }, admin)).status).toBe(200);
    expect((await h.client().post(`/api/admin/withdrawals/${b.id}/reject`, {}, admin)).status).toBe(409);
    await cron();
    const list = (await p.get('/api/wallet/money')).body.withdrawals;
    const st = Object.fromEntries(list.map((w: any) => [w.id, w.status]));
    expect([st[big.id], st[a.id], st[b.id]]).toEqual(['done', 'done', 'rejected']);
    expect(await balance(p)).toBe(start - 60 - 45);
    expect(report.totals.owed).toBeGreaterThanOrEqual(60 + 40); // waiting for review when the report was taken
    await expectLedgerConsistent(h.db, id);
  });

  it('can be cancelled until paying starts', async () => {
    const { p, id } = await funded(carol, 10n * U);
    const before = await balance(p);
    const w = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 5 })).body.withdrawal;
    const c = await p.post(`/api/wallet/withdrawals/${w.id}/cancel`, {});
    expect(c.body).toMatchObject({ withdrawal: { status: 'cancelled' }, balance: before });
    expect((await p.post(`/api/wallet/withdrawals/${w.id}/cancel`, {})).status).toBe(409);
    const other = await walletClient(alice);
    const w2 = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 2 })).body.withdrawal;
    expect((await other.p.post(`/api/wallet/withdrawals/${w2.id}/cancel`, {})).status).toBe(404);
    expect((await p.post(`/api/wallet/withdrawals/${w2.id}/cancel`, {})).status).toBe(200);
    await expectLedgerConsistent(h.db, id);
  });

  it('waits when the hot wallet is short, then continues once it is topped up', async () => {
    const { p } = await funded(fresh(), 10n * U);
    chain.balances.set(chain.key(USDT, HOT), 0n);
    const w = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 3 })).body.withdrawal;
    await cron();
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, w.id)).toEqual({ status: 'queued', reason: '出款錢包的幣不夠，補足後會自動繼續' });
    chain.give(USDT, HOT, 100n * U);
    await cron();
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, w.id)).toEqual({ status: 'done', reason: null });
  });

  it('refunds a withdrawal whose transaction reverted', async () => {
    const { p, id } = await funded(fresh(), 10n * U);
    chain.give(USDT, HOT, 100n * U);
    const before = await balance(p);
    chain.revertNext = true;
    const w = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 4 })).body.withdrawal;
    await cron();
    expect(await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, w.id)).toEqual({ status: 'failed' });
    expect(await balance(p)).toBe(before);
    await expectLedgerConsistent(h.db, id);
  });

  it('never pays twice: a failed broadcast is retried with the same signed transaction', async () => {
    const who = fresh();
    const { p } = await funded(who, 10n * U);
    chain.give(USDT, HOT, 100n * U);
    const paidBefore = chain.paidTo(who.address);
    chain.failBroadcasts = 1_000; // the node stays down for this whole run
    const w = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 6 })).body.withdrawal;
    const first = await cron();
    expect(first.withdrawals).toBe(0);
    chain.failBroadcasts = 0;
    const signed = await row<{ status: string; tx_hash: string; nonce: number }>(h.db, `SELECT status, tx_hash, nonce FROM withdrawals WHERE id = ?`, w.id);
    expect(signed!.status).toBe('signed');
    await cron();
    const done = await row<{ status: string; tx_hash: string; nonce: number }>(h.db, `SELECT status, tx_hash, nonce FROM withdrawals WHERE id = ?`, w.id);
    expect(done).toEqual({ ...signed, status: 'done' });
    expect(chain.paidTo(who.address) - paidBefore).toBe(6n * U);
  });

  it('refunds a transaction that can never be mined (its nonce was used by another one)', async () => {
    const { p, id } = await funded(fresh(), 10n * U);
    chain.give(USDT, HOT, 100n * U);
    const before = await balance(p);
    chain.mine = false; // stays in the mempool
    const w = (await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 5 })).body.withdrawal;
    await cron();
    expect((await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, w.id))!.status).toBe('sent');
    chain.minedNonce++; // the operator used the hot wallet by hand
    chain.mine = true;
    await cron(); // too soon to give up
    expect((await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, w.id))!.status).toBe('sent');
    h.clock.now += 4 * 60_000;
    await cron();
    expect((await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, w.id))).toEqual({ status: 'failed', reason: '出款沒有送出，已退回餘額' });
    expect(await balance(p)).toBe(before);
    await expectLedgerConsistent(h.db, id);
  });
});

describe('money cron', () => {
  it('runs one at a time', async () => {
    const [a, b] = await Promise.all([cron(), cron()]);
    expect([a.ran, b.ran].sort()).toEqual([false, true]);
  });

  it('does nothing when money is off', async () => {
    expect(await runMoneyJobs({ ...h.env, MONEY: 'off' }, { now: () => h.clock.now, sleep: async () => {}, chain: () => chain })).toMatchObject({ ran: false });
    const off = await createHarness();
    try {
      const p = off.client();
      await p.boot();
      expect((await p.get('/api/config')).body.config.money).toBeNull();
      expect((await p.get('/api/wallet/money')).status).toBe(403);
    } finally {
      await off.dispose();
    }
  });
});
