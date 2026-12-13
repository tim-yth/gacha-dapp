// Sweeping per-account deposit addresses (server/money/sweeps.ts) against a fake chain:
// only addresses holding money, batches of 20, a signed sweep is re-sent (never signed twice),
// a sweeper short of BNB stops (and the owner is told), nothing is swept twice.
import type { Miniflare } from 'miniflare';
import type { Hex } from 'viem';
import { getAddress, keccak256, toHex } from 'viem';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../server/env';
import type { ChainClient } from '../server/money/chain';
import type { SweepChain, SweepFee, SweepReceipt } from '../server/money/sweep-chain';
import { runSweepJobs } from '../server/money/sweeps';
import { sweeperGasText } from '../server/notify/format';
import { runNotifyJobs } from '../server/notify/jobs';
import type { TelegramClient } from '../server/notify/telegram';
import { depositAddressFor, depositSalt } from '../shared/deposit-address';
import { createDb, row, T0 } from './helpers';

const FACTORY = getAddress('0x4d5be75e8af1b38064cc205cbaf7da5ecb734be3');
const FORWARDER = getAddress('0x9b378bf23e1463b350f3c828126b8f71a768df90');
const USDT = getAddress('0x06bd0caf16d057f23ec326392996070958c4d260');
const USDC = getAddress('0xcf678387463304976c4807d8a6f916aed1172cba');
const HOT = getAddress('0x5200eee907b5051ae6ba5ede74a0ce54f03ef61b');
const SWEEPER = getAddress('0x9162e4f79c0f80a3415bd397c0e8befa7c48c79e');
const E18 = 10n ** 18n;

/** A tiny chain: token balances, a sweeper that signs, and factory.sweep moving whole balances. */
class FakeSweepChain implements SweepChain {
  balances = new Map<string, bigint>();
  bnb = E18;
  minedNonce = 0;
  head = 1_000;
  autoMine = true;
  revertNext = false;
  failBroadcast = 0;
  signed: { nonce: number; salts: Hex[]; tokens: `0x${string}`[]; hash: Hex }[] = [];
  sent: Hex[] = [];
  private txs = new Map<Hex, { nonce: number; salts: Hex[]; tokens: `0x${string}`[]; hash: Hex }>();
  private mined = new Map<Hex, SweepReceipt>();
  private bySalt = new Map<Hex, `0x${string}`>();

  private accounts: () => string[];

  constructor(accounts: () => string[]) {
    this.accounts = accounts;
  }

  private key(token: string, owner: string) {
    return `${token.toLowerCase()}:${owner.toLowerCase()}`;
  }
  setBalance(token: `0x${string}`, owner: `0x${string}`, v: bigint) {
    this.balances.set(this.key(token, owner), v);
  }
  balance(token: `0x${string}`, owner: `0x${string}`) {
    return this.balances.get(this.key(token, owner)) ?? 0n;
  }
  sweeperAddress() {
    return SWEEPER;
  }
  async blockNumber() {
    return (this.head += 5);
  }
  async tokenBalance(token: `0x${string}`, owner: `0x${string}`) {
    return this.balance(token, owner);
  }
  async nativeBalance() {
    return this.bnb;
  }
  async nonce() {
    return this.minedNonce;
  }
  async superseded(_owner: `0x${string}`, nonce: number) {
    return this.minedNonce > nonce;
  }
  async estimateSweep(_f: `0x${string}`, salts: Hex[]): Promise<SweepFee> {
    return { gas: 50_000n + 60_000n * BigInt(salts.length), gasPrice: 1_000_000_000n };
  }
  async signSweep(_f: `0x${string}`, salts: Hex[], tokens: `0x${string}`[], nonce: number) {
    const raw = toHex(JSON.stringify({ nonce, salts, tokens, n: this.signed.length }));
    const tx = { nonce, salts, tokens, hash: keccak256(raw) };
    this.signed.push(tx);
    this.txs.set(raw, tx);
    return { raw, hash: tx.hash };
  }
  async receipt(hash: Hex) {
    return this.mined.get(hash) ?? null;
  }
  async broadcast(raw: Hex) {
    if (this.failBroadcast > 0) {
      this.failBroadcast--;
      throw new Error('rpc down');
    }
    this.sent.push(raw);
    const tx = this.txs.get(raw)!;
    if (this.autoMine && !this.mined.has(tx.hash)) this.mine(tx);
  }
  /** Mine a broadcast transaction: factory.sweep moves each address's whole balance to the hot wallet. */
  mineAll() {
    for (const raw of this.sent) {
      const tx = this.txs.get(raw)!;
      if (!this.mined.has(tx.hash)) this.mine(tx);
    }
  }
  private mine(tx: { nonce: number; salts: Hex[]; tokens: `0x${string}`[]; hash: Hex }) {
    for (const a of this.accounts()) this.bySalt.set(depositSalt(a), depositAddressFor(FACTORY, FORWARDER, a));
    this.minedNonce = tx.nonce + 1;
    const block = (this.head += 1);
    if (this.revertNext) {
      this.revertNext = false;
      this.mined.set(tx.hash, { status: 'reverted', blockNumber: block, swept: [] });
      return;
    }
    const swept: SweepReceipt['swept'] = [];
    for (const salt of tx.salts) {
      const address = this.bySalt.get(salt)!;
      for (const token of tx.tokens) {
        const amount = this.balance(token, address);
        if (amount === 0n) continue;
        this.setBalance(token, address, 0n);
        this.setBalance(token, HOT, this.balance(token, HOT) + amount);
        swept.push({ salt, depositAddress: address, token, to: HOT, amount });
      }
    }
    this.mined.set(tx.hash, { status: 'success', blockNumber: block, swept });
  }
}

let mf: Miniflare;
let db: D1Database;
let clock: number;
let chain: FakeSweepChain;
let accounts: string[];
let seq = 0;

function env(extra: Partial<Env> & { SWEEP_KEY?: string } = {}) {
  return {
    DB: db,
    MODE: 'testnet',
    MONEY: 'on',
    CHAIN_ID: '97',
    DEPOSIT_ADDRESS: HOT,
    MONEY_TOKENS: JSON.stringify([
      { symbol: 'USDT', address: USDT, decimals: 18 },
      { symbol: 'USDC', address: USDC, decimals: 18 },
    ]),
    MONEY_CONFIRMATIONS: '3',
    DEPOSIT_FACTORY: FACTORY,
    DEPOSIT_FORWARDER: FORWARDER,
    SWEEP_KEY: '0xkey',
    ...extra,
  } as Env & { SWEEP_KEY?: string };
}

const deps = () => ({
  now: () => clock,
  sleep: async (ms: number) => void (clock += ms),
  sweepChain: () => chain,
});

const run = (extra: Partial<Env> & { SWEEP_KEY?: string } = {}) => runSweepJobs(env(extra), deps());

async function account(): Promise<{ id: string; address: `0x${string}` }> {
  const id = `acc-${++seq}`;
  await db
    .prepare(`INSERT INTO accounts (id, kind, address, display_name, created_at) VALUES (?, 'wallet', ?, ?, ?)`)
    .bind(id, getAddress(`0x${(seq + 0x1000).toString(16).padStart(40, '0')}`), id, clock)
    .run();
  accounts.push(id);
  return { id, address: depositAddressFor(FACTORY, FORWARDER, id) };
}

/** A credited deposit (to the account's own address unless `shared`); the chain holds `onChain` there. */
async function deposit(acc: { id: string; address: `0x${string}` }, token: `0x${string}`, cents: number, opts: { onChain?: bigint; shared?: boolean } = {}) {
  const id = `dep-${++seq}`;
  const raw = BigInt(cents) * 10n ** 16n;
  await db
    .prepare(
      `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, to_address, tx_hash, log_index, block_number,
         amount_raw, amount_cents, status, created_at) VALUES (?, ?, 97, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'credited', ?)`,
    )
    .bind(id, acc.id, token === USDT ? 'USDT' : 'USDC', token, HOT, opts.shared ? null : acc.address, `0x${seq.toString(16).padStart(64, '0')}`,
      chain.head, raw.toString(), cents, clock)
    .run();
  if (!opts.shared) chain.setBalance(token, acc.address, chain.balance(token, acc.address) + (opts.onChain ?? raw));
  return id;
}

const sweeps = async () => (await db.prepare(`SELECT * FROM sweeps ORDER BY created_at, nonce`).all<Record<string, any>>()).results;

beforeEach(async () => {
  ({ mf, db } = await createDb());
  clock = T0;
  accounts = [];
  chain = new FakeSweepChain(() => accounts);
});

afterEach(async () => {
  await mf.dispose();
});

describe('sweeping deposit addresses', () => {
  it('sweeps only addresses that hold money and marks the rest without a sweep', async () => {
    const a = await account();
    const b = await account();
    const c = await account();
    const d1 = await deposit(a, USDT, 500);
    const d2 = await deposit(b, USDT, 300, { onChain: 0n }); // already moved by an earlier sweep
    const d3 = await deposit(c, USDT, 200, { shared: true }); // the shared address is the hot wallet itself
    const r = await run();
    expect(r).toMatchObject({ ran: true, swept: 1 });
    const [s] = await sweeps();
    expect(s.status).toBe('done');
    expect(JSON.parse(s.items)).toEqual([{ account: a.id, address: a.address, salt: depositSalt(a.id) }]);
    expect(JSON.parse(s.moved)).toEqual([{ address: a.address, token: USDT, raw: (5n * E18).toString() }]);
    expect(chain.signed).toHaveLength(1);
    expect(chain.signed[0].salts).toEqual([depositSalt(a.id)]);
    expect(chain.balance(USDT, a.address)).toBe(0n);
    expect(chain.balance(USDT, HOT)).toBe(5n * E18);
    expect(await row(db, `SELECT sweep_id, swept_at FROM deposits WHERE id = ?`, d1)).toEqual({ sweep_id: s.id, swept_at: clock });
    expect(await row(db, `SELECT sweep_id, swept_at FROM deposits WHERE id = ?`, d2)).toMatchObject({ sweep_id: null, swept_at: expect.any(Number) });
    expect(await row(db, `SELECT sweep_id, swept_at FROM deposits WHERE id = ?`, d3)).toMatchObject({ sweep_id: null, swept_at: expect.any(Number) });
  });

  it('sweeps at most 20 addresses per transaction, every token an address holds', async () => {
    const accs = [];
    for (let i = 0; i < 25; i++) {
      const acc = await account();
      accs.push(acc);
      await deposit(acc, USDT, 100 + i);
    }
    await deposit(accs[0], USDC, 700);
    const r = await run();
    expect(r.swept).toBe(2);
    expect(chain.signed.map((t) => t.salts.length)).toEqual([20, 5]);
    expect(chain.signed[0].tokens).toEqual([USDT, USDC]);
    expect(chain.signed.map((t) => t.nonce)).toEqual([0, 1]);
    for (const acc of accs) expect(chain.balance(USDT, acc.address)).toBe(0n);
    expect(chain.balance(USDC, HOT)).toBe(7n * E18);
    expect(await row(db, `SELECT COUNT(*) AS n FROM deposits WHERE swept_at IS NULL`)).toEqual({ n: 0 });
  });

  it('re-sends the same signed transaction after a failed broadcast, never signs a second one', async () => {
    const a = await account();
    await deposit(a, USDT, 500);
    chain.failBroadcast = 1_000;
    const first = await run();
    expect(first.swept).toBe(0);
    let [s] = await sweeps();
    expect(s.status).toBe('signed');
    expect(s.reason).toMatch(/會自動重試/);
    expect(chain.signed).toHaveLength(1);

    // Sent but not mined: the next run re-sends the very same transaction after a minute.
    chain.failBroadcast = 0;
    chain.autoMine = false;
    clock += 60_000;
    await run();
    [s] = await sweeps();
    expect(s.status).toBe('sent');
    clock += 61_000;
    chain.autoMine = true;
    const third = await run();
    expect(third.swept).toBe(1);
    expect(chain.signed).toHaveLength(1);
    expect(chain.sent.length).toBeGreaterThanOrEqual(2);
    expect(new Set(chain.sent).size).toBe(1);
    expect(chain.sent[0]).toBe(s.raw_tx);
    expect((await sweeps()).map((x) => x.status)).toEqual(['done']);
    expect(chain.balance(USDT, HOT)).toBe(5n * E18);
  });

  it('a reverted sweep releases its deposits for the next one', async () => {
    const a = await account();
    const d = await deposit(a, USDT, 500);
    chain.revertNext = true;
    expect((await run()).swept).toBe(0);
    expect((await sweeps())[0]).toMatchObject({ status: 'failed', reason: '鏈上交易沒有成功' });
    expect(await row(db, `SELECT sweep_id, swept_at FROM deposits WHERE id = ?`, d)).toEqual({ sweep_id: null, swept_at: null });
    clock += 60_000;
    expect((await run()).swept).toBe(1);
    expect((await sweeps()).map((x) => x.status)).toEqual(['failed', 'done']);
    expect(chain.balance(USDT, HOT)).toBe(5n * E18);
  });

  it('stops when the sweeper cannot pay the fee, tells the owner, and goes on once topped up', async () => {
    const a = await account();
    const d = await deposit(a, USDT, 500);
    chain.bnb = 1_000n;
    const r = await run();
    expect(r).toMatchObject({ ran: true, swept: 0, lowGas: true });
    expect(chain.signed).toHaveLength(0);
    expect(await sweeps()).toHaveLength(0);
    expect(await row(db, `SELECT sweep_id, swept_at FROM deposits WHERE id = ?`, d)).toEqual({ sweep_id: null, swept_at: null });
    const state = await row<{ value: string }>(db, `SELECT value FROM sweep_state WHERE key = 'low_gas'`);
    expect(JSON.parse(state!.value)).toEqual({ address: SWEEPER, have: '1000', need: (110_000n * 1_000_000_000n).toString(), waiting: 1 });

    // The owner hears about it once (then at most every 6 hours).
    const messages: string[] = [];
    const telegram: TelegramClient = {
      sendMessage: async (_chat: string, text: string) => (messages.push(text), messages.length),
    } as unknown as TelegramClient;
    const notifyEnv = env({ NOTIFY: 'on', NOTIFY_DAILY: 'off', TELEGRAM_BOT_TOKEN: '123456:abcdefghijklmnopqrstuvwxyz', TELEGRAM_OWNER_ID: '42' });
    const notifyDeps = { now: () => clock, chain: () => ({ hotAddress: () => null }) as unknown as ChainClient, telegram: () => telegram };
    await runNotifyJobs(notifyEnv, notifyDeps);
    await runNotifyJobs(notifyEnv, notifyDeps);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('歸集錢包手續費不足');
    expect(messages[0]).toContain('0.0001');

    chain.bnb = E18;
    clock += 60_000;
    expect((await run()).swept).toBe(1);
    expect(await row(db, `SELECT COUNT(*) AS n FROM sweep_state`)).toEqual({ n: 0 });
  });

  it('never sweeps an already swept deposit again, and needs the sweeper key', async () => {
    const a = await account();
    await deposit(a, USDT, 500);
    expect(await run({ SWEEP_KEY: '' })).toEqual({ ran: false, swept: 0 });
    expect((await run()).swept).toBe(1);
    clock += 60_000;
    // Money arriving without a credited deposit (not confirmed yet) isn't swept on its own.
    chain.setBalance(USDT, a.address, 2n * E18);
    expect((await run()).swept).toBe(0);
    expect(chain.signed).toHaveLength(1);
    // A new credited deposit to the same address is swept (with the earlier unconfirmed money).
    clock += 60_000;
    await deposit(a, USDT, 300);
    expect((await run()).swept).toBe(1);
    expect(chain.signed).toHaveLength(2);
    expect(chain.balance(USDT, HOT)).toBe(10n * E18);
  });

  it('formats the low-fee message', () => {
    const net = { chainId: 97, shortName: 'BNB Chain', explorer: 'https://testnet.bscscan.com', nativeSymbol: 'BNB', testnet: true };
    const text = sweeperGasText(net, {
      address: SWEEPER, have: '1000', need: '0', waiting: 3,
    });
    expect(text).toContain('不夠付下一筆歸集');
    expect(text).toContain('3 個玩家儲值地址');
    expect(text).toContain('網路：BNB Chain');
    expect(text).toContain('補 BNB 後會自動繼續歸集。');
    expect(sweeperGasText({ ...net, chainId: 80002, shortName: 'Polygon', explorer: 'https://amoy.polygonscan.com', nativeSymbol: 'POL' }, {
      address: SWEEPER, have: '1000', need: '5000000000000000', waiting: 1,
    })).toContain('・手續費 POL 只剩 0.0000，下一筆歸集要 0.0050');
  });
});
