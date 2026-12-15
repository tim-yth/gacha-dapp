// D1 rows written by the money cron worker (worker/money-cron.ts) — the free plan allows 100,000 a day for
// the whole account (docs/money/README.md → D1 寫入量). Seven networks set up like production, everything
// switched on, nothing to pay or sweep: an hour of the cron plan (server/money/cron-plan.ts) is measured
// with the D1 meter (test/d1-meter.ts, index entries counted like D1 does). Also: the 5-minute scan still
// finds an unreported deposit, the old per-token cursors become one without skipping a block, and with
// work waiting the withdrawal and sweep leases still let only one run at a time do it.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { keccak256, toHex } from 'viem';
import type { Hex } from 'viem';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AnchorChain } from '../server/anchor/chain';
import { runAnchorJobs } from '../server/anchor/jobs';
import { sweepExpiredCards } from '../server/cards';
import type { MoneySettings } from '../server/money/config';
import { moneySettings } from '../server/money/config';
import { ANCHOR_SLOT, NOTIFY_SLOT, SCAN_EVERY_MINUTES, cronJobs, minuteOf, scanDue, scanSlot } from '../server/money/cron-plan';
import { scanDeposits } from '../server/money/deposits';
import { cronNetworks, runMoneyJobs } from '../server/money/jobs';
import type { SweepChain } from '../server/money/sweep-chain';
import { runSweepJobs } from '../server/money/sweeps';
import { runNotifyJobs } from '../server/notify/jobs';
import type { TelegramClient } from '../server/notify/telegram';
import { fromTron, toTron } from '../shared/tron';
import { meterD1 } from './d1-meter';
import type { D1Meter } from './d1-meter';
import { FakeChain, HOT } from './fake-chain';
import { createHarness, row } from './helpers';
import type { Harness, TestClient } from './helpers';

const DEP = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B' as const;
const USDT = '0x1111111111111111111111111111111111111111' as const;
const USDC = '0x2222222222222222222222222222222222222222' as const;
const FACTORY = '0x6666666666666666666666666666666666666666' as const;
const FORWARDER = '0x7777777777777777777777777777777777777777' as const;
const TRON_FACTORY = '0x8888888888888888888888888888888888888888' as const;
const NILE_USDT = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
const STRANGER = '0x5555555555555555555555555555555555555555' as const;
const SWEEPER = '0x9162e4F79C0f80a3415bD397c0e8BeFA7c48c79e' as const;
const NILE = 3448148188;
const U18 = 10n ** 18n;
/** Production's networks (testnet ids): BNB Chain main, then Polygon, Base, Ethereum, Optimism, Arbitrum, TRON. */
const EVM = [80002, 84532, 11155111, 11155420, 421614];
const IDS = [97, ...EVM, NILE];
const tokens = [{ symbol: 'USDT', address: USDT, decimals: 18 }, { symbol: 'USDC', address: USDC, decimals: 18 }];

const ENV = {
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: DEP,
  MONEY_TOKENS: JSON.stringify(tokens),
  MONEY_CONFIRMATIONS: '3',
  MONEY_MIN_WITHDRAW: '1',
  MONEY_AUTO_WITHDRAW_MAX: '50',
  MONEY_DAILY_WITHDRAW_MAX: '80',
  DEPOSIT_FACTORY: FACTORY,
  DEPOSIT_FORWARDER: FORWARDER,
  DEPOSIT_ROLLOVER: '0',
  MONEY_CHAINS: JSON.stringify([
    ...EVM.map((chainId) => ({ chainId, tokens, depositFactory: FACTORY, depositForwarder: FORWARDER, confirmations: 3 })),
    { chainId: NILE, tokens: [{ symbol: 'USDT', address: NILE_USDT, decimals: 6 }], depositFactory: toTron(TRON_FACTORY), depositForwarder: toTron(FORWARDER), confirmations: 3 },
  ]),
  NOTIFY: 'on',
  TELEGRAM_BOT_TOKEN: '123456:test-token-for-the-fake-telegram',
  TELEGRAM_OWNER_ID: '42',
  ANCHOR: 'on',
  ANCHOR_CONTRACT: '0x1E01BCC84Fc8FA3E7D573dB86A661557e3f547D8',
  ANCHOR_CHAIN_ID: '97',
  ANCHOR_INTERVAL_MINUTES: '60',
};

let h: Harness;
let meter: D1Meter;
const chains: Record<number, FakeChain> = {};
const sent: string[] = [];
const telegram: TelegramClient = {
  sendMessage: async (_chat, text) => (sent.push(text), sent.length),
  editMessageText: async () => {},
  answerCallbackQuery: async () => {},
};

/** The anchor wallet: every signed batch is mined at once with its event. */
const anchored = new Map<string, { root: Hex; count: number; firstSeq: number }>();
let anchorNonce = 0;
const anchorChain: AnchorChain = {
  blockNumber: async () => 1_000_000,
  receipt: async (hash) => {
    const a = anchored.get(hash);
    return a ? { status: 'success', blockNumber: 1, events: [{ root: a.root.toLowerCase() as Hex, count: a.count, firstSeq: a.firstSeq }] } : null;
  },
  address: () => HOT,
  nonce: async () => anchorNonce,
  nativeBalance: async () => 10n ** 18n,
  signAnchor: async (root, count, firstSeq, nonce) => {
    const hash = keccak256(toHex(`anchor-${nonce}-${root}`));
    anchored.set(hash, { root, count, firstSeq });
    anchorNonce++;
    return { raw: toHex(`raw-${hash}`) as Hex, hash };
  },
  broadcast: async () => {},
};

/** The sweeper: balances from the network's fake chain; `sweepGate` holds a run inside its lease. */
let sweepGate: Promise<void> | null = null;
let sweepGateEntered: () => void = () => {};
const sweepChain = (s: MoneySettings): SweepChain => ({
  sweeperAddress: () => SWEEPER,
  blockNumber: async () => chains[s.chainId].head,
  tokenBalance: (token, owner) => chains[s.chainId].tokenBalance(token, owner),
  nativeBalance: async () => {
    if (sweepGate) {
      sweepGateEntered();
      await sweepGate;
    }
    return 0n; // no coin for the fee: the run stops at low_gas without sending anything
  },
  nonce: async () => 0,
  superseded: async () => false,
  estimateSweep: async () => ({ gas: 100_000n, gasPrice: 1n }),
  signSweep: async () => {
    throw new Error('not in this test');
  },
  receipt: async () => null,
  broadcast: async () => {},
});

/** Sleeping moves the test clock and lets a block pass on every network. */
const sleep = async (ms: number) => {
  h.clock.now += ms;
  for (const c of Object.values(chains)) c.advance(1);
};
const moneyDeps = () => ({ now: () => h.clock.now, sleep, chain: (s: MoneySettings) => chains[s.chainId] });
const env = () => ({ ...h.env, HOT_WALLET_KEY: 'unused-by-fake', SWEEP_KEY: 'unused-by-fake', ANCHOR_KEY: 'unused-by-fake' });

/** One cron minute, as worker/money-cron.ts runs it (without the SELF fan-out). */
async function cronMinute(minute: number): Promise<string[]> {
  h.clock.now = minute * 60_000 + 1_000;
  await sweepExpiredCards(h.env.DB, h.clock.now);
  const networks = await cronNetworks(env());
  const jobs = cronJobs(minute, networks.map((n) => ({ chainId: n.chainId, sweeps: !!(n.depositFactory && n.depositForwarder) })), { notify: true, anchor: true });
  const errors: string[] = [];
  await Promise.all(
    jobs.map(async (name) => {
      const [, kind, id] = /^(money|sweep):(\d+)$/.exec(name) ?? [];
      if (kind === 'money') {
        const r = await runMoneyJobs(env(), moneyDeps(), Number(id), { minute, scan: 'due' });
        if (r.error) errors.push(r.error);
      } else if (kind === 'sweep') {
        const r = await runSweepJobs(env(), { now: () => h.clock.now, sleep, sweepChain }, Number(id));
        if (r.error) errors.push(r.error);
      } else if (name === 'notify') {
        const r = await runNotifyJobs(env(), { now: () => h.clock.now, chain: (s) => chains[s.chainId], telegram: () => telegram });
        if (r.error) errors.push(r.error);
      } else if (name === 'anchor') {
        const r = await runAnchorJobs(env(), { now: () => h.clock.now, sleep, chain: () => anchorChain });
        if (r.error) errors.push(r.error);
      }
    }),
  );
  // Blocks keep coming on every network (the cursors move, as they do in production).
  for (const c of Object.values(chains)) c.advance(20);
  return errors;
}

async function walletClient(): Promise<{ p: TestClient; id: string }> {
  const acct = privateKeyToAccount(generatePrivateKey());
  const p = h.client();
  await p.boot();
  const n = await p.post('/api/auth/nonce', { address: acct.address, chainId: 97 });
  const v = await p.post('/api/auth/verify', { message: n.body.message, signature: await acct.signMessage({ message: n.body.message }) });
  expect(v.status).toBe(200);
  await p.adult();
  return { p, id: v.body.account.id };
}

const balance = async (p: TestClient): Promise<number> => (await p.get('/api/me')).body.account.balance;

let M0: number;

beforeAll(async () => {
  for (const id of IDS) {
    const c = new FakeChain(HOT, String(id), id);
    if (id === NILE) {
      c.decimals.set(fromTron(NILE_USDT)!.toLowerCase(), 6);
      c.create2Prefix = '0x41';
    }
    chains[id] = c;
  }
  h = await createHarness({ env: ENV, deps: { chain: (s: MoneySettings) => chains[s.chainId] } });
  meter = meterD1(h.db);
  h.env.DB = meter.db;
  M0 = minuteOf(h.clock.now) + 1;
});
afterAll(async () => {
  await h.dispose();
});

describe('cron plan', () => {
  it('money and sweeps every minute, notify and anchor every 5 minutes in their own minute', () => {
    const nets = IDS.map((chainId) => ({ chainId, sweeps: chainId !== 84532 }));
    const per = [0, 1, 2, 3, 4].map((k) => cronJobs(1000 + k, nets, { notify: true, anchor: true }));
    for (const jobs of per) {
      expect(jobs.filter((j) => j.startsWith('money:'))).toHaveLength(7);
      expect(jobs.filter((j) => j.startsWith('sweep:'))).toHaveLength(6);
    }
    expect(per.map((j) => j.includes('notify'))).toEqual([0, 1, 2, 3, 4].map((k) => (1000 + k) % 5 === NOTIFY_SLOT));
    expect(per.map((j) => j.includes('anchor'))).toEqual([0, 1, 2, 3, 4].map((k) => (1000 + k) % 5 === ANCHOR_SLOT));
    expect(cronJobs(1000, nets, { notify: false, anchor: false }).some((j) => j === 'notify' || j === 'anchor')).toBe(false);
  });

  it('each network scans exactly once every 5 minutes, spread over the minutes', () => {
    const nets = IDS.map((chainId) => ({ chainId }));
    expect(IDS.map((id) => scanSlot(id, nets))).toEqual([0, 1, 2, 3, 4, 0, 1]);
    for (const id of IDS) {
      for (const base of [0, 7, 28_000_003]) {
        const due = Array.from({ length: SCAN_EVERY_MINUTES }, (_, k) => scanDue(base + k, id, nets)).filter(Boolean);
        expect(due).toHaveLength(1);
      }
    }
    // A network no longer configured still has a slot.
    expect(scanSlot(56, nets)).toBe(56 % SCAN_EVERY_MINUTES);
  });
});

describe('D1 rows written by the idle cron', () => {
  it('an idle hour of every background job stays within 5,000 rows a day', { timeout: 600_000 }, async () => {
    // A player with a deposit address on every network (so the scan looks at personal addresses too).
    const { p } = await walletClient();
    expect((await p.get('/api/wallet/money')).status).toBe(200);
    await p.get(`/api/wallet/money?chainId=${NILE}`);
    // Warm up: cursors created, the first anchor batch, notify's start time, network checks.
    for (let k = 0; k < 10; k++) expect(await cronMinute(M0 + k)).toEqual([]);
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposit_addresses`)).toEqual({ n: IDS.length });
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM chain_cursors WHERE key LIKE 'scan:%'`)).toEqual({ n: IDS.length });

    meter.reset();
    for (let k = 10; k < 70; k++) expect(await cronMinute(M0 + k)).toEqual([]);
    const hour = meter.total();
    const breakdown = meter.bySql().map(([sql, n]) => `${String(n).padStart(4)}  ${sql.slice(0, 110)}`).join('\n');
    console.log(`[d1-writes] idle cron: ${hour} rows/hour ≈ ${hour * 24} rows/day (budget ${Math.floor(5_000 / 24)}/hour)\n${breakdown}`);
    expect(hour).toBeLessThanOrEqual(Math.floor(5_000 / 24));
    // What is left: one cursor move per network per scan, and the notify and anchor leases.
    expect(meter.log.every((e) => /chain_cursors|leases/.test(e.sql))).toBe(true);
    expect(sent).toEqual([]);
    // Notify and anchor did run, 12 times each, under their leases (acquire + release: 2 rows a run).
    const leases = meter.log.filter((e) => /leases/.test(e.sql)).reduce((a, e) => a + e.rows, 0);
    expect(leases).toBe(2 * 2 * (60 / 5));
    expect((await h.db.prepare(`SELECT name FROM leases ORDER BY name`).all<{ name: string }>()).results.map((r) => r.name)).toEqual(['anchor-cron', 'notify']);
  });
});

describe('deposits with the 5-minute scan', () => {
  beforeEach(() => {
    meter.reset();
  });

  it('an unreported deposit is found by its network\'s next scan', async () => {
    const { p } = await walletClient();
    const addr = (await p.get('/api/wallet/money')).body.depositAddress as `0x${string}`;
    let minute = minuteOf(h.clock.now) + 1;
    await cronMinute(minute++); // the address is assigned on every network
    const before = await balance(p);
    const base = chains[84532];
    base.transfer(USDC, STRANGER, addr, 4n * U18);
    base.advance(3);
    const nets = moneySettings(h.env)!.networks;
    let waited = 0;
    while ((await balance(p)) === before) {
      expect(waited).toBeLessThan(SCAN_EVERY_MINUTES);
      // Not credited in a minute Base doesn't scan.
      const due = scanDue(minute, 84532, nets);
      await cronMinute(minute++);
      waited++;
      if (!due) expect(await balance(p)).toBe(before);
    }
    expect(await balance(p)).toBe(Math.round((before + 4) * 100) / 100);
  });

  it('a reported deposit is still checked every minute', async () => {
    const { p } = await walletClient();
    const minute = minuteOf(h.clock.now) + 1;
    const before = await balance(p);
    const amoy = chains[80002];
    const tx = amoy.transfer(USDT, privateKeyToAccount(generatePrivateKey()).address, DEP, 2n * U18);
    // Reported right after sending (no confirmations yet), then confirmed.
    const r = await p.post('/api/wallet/deposits', { txHash: tx, chainId: 80002 });
    expect(r.body.status).toBe('pending');
    amoy.advance(3);
    // Polygon's scan isn't due in this minute; the report is checked anyway.
    const nets = moneySettings(h.env)!.networks;
    const m = scanDue(minute, 80002, nets) ? minute + 1 : minute;
    await cronMinute(m);
    expect(await row(h.db, `SELECT status FROM deposit_reports WHERE tx_hash = ?`, tx.toLowerCase())).toEqual({ status: 'done' });
    // Sent from a wallet that isn't an account: kept as unmatched, nothing credited to this player.
    expect(await balance(p)).toBe(before);
  });

  it('the old per-token cursors become one, starting at the lowest, without skipping a block', async () => {
    const { p } = await walletClient();
    const addr = (await p.get('/api/wallet/money')).body.depositAddress as `0x${string}`;
    await cronMinute(minuteOf(h.clock.now) + 1);
    const before = await balance(p);
    const eth = chains[11155111];
    const at = eth.head - 50;
    // Before this version: a cursor per token for the shared address and per token for personal addresses.
    await h.db.batch([
      h.db.prepare(`DELETE FROM chain_cursors WHERE key = 'scan:11155111'`),
      h.db.prepare(`INSERT INTO chain_cursors (key, block) VALUES (?, ?)`).bind(`deposits:11155111:${USDT.toLowerCase()}`, eth.head - 5),
      h.db.prepare(`INSERT INTO chain_cursors (key, block) VALUES (?, ?)`).bind(`deposits:11155111:${USDC.toLowerCase()}`, eth.head - 5),
      h.db.prepare(`INSERT INTO chain_cursors (key, block) VALUES (?, ?)`).bind(`personal-deposits:11155111:${USDT.toLowerCase()}`, at - 1),
      h.db.prepare(`INSERT INTO chain_cursors (key, block) VALUES (?, ?)`).bind(`personal-deposits:11155111:${USDC.toLowerCase()}`, eth.head - 5),
      // Another network's old cursor is not this network's.
      h.db.prepare(`INSERT INTO chain_cursors (key, block) VALUES ('deposits:111551110:x', 1)`),
    ]);
    // A transfer in the block right after the lowest old cursor (personal USDT) — the shared cursors were past it.
    eth.logs.push({ token: USDT, from: STRANGER, to: addr, value: 3n * U18, txHash: keccak256(toHex('old-cursor-gap')), logIndex: 0, blockNumber: at });
    const settings = moneySettings(h.env)!.networks.find((x) => x.chainId === 11155111)!;
    const n = await scanDeposits({ db: h.env.DB, settings, chain: eth, now: () => h.clock.now });
    expect(n).toBe(1);
    expect(await balance(p)).toBe(Math.round((before + 3) * 100) / 100);
    const keys = (await h.db.prepare(`SELECT key, block FROM chain_cursors WHERE key LIKE '%11155111%' ORDER BY key`).all<{ key: string; block: number }>()).results;
    expect(keys).toEqual([{ key: 'deposits:111551110:x', block: 1 }, { key: 'scan:11155111', block: eth.head - 3 + 1 }]);
    // Once only: the next scan with nothing new writes just the cursor.
    meter.reset();
    eth.advance(1);
    await scanDeposits({ db: meter.db, settings, chain: eth, now: () => h.clock.now });
    expect(meter.log.map((e) => e.sql)).toEqual([expect.stringMatching(/^UPDATE chain_cursors/)]);
  });
});

describe('leases when there is work', () => {
  it('a withdrawal waiting: one run pays it, the other finds the lease taken', async () => {
    const { p } = await walletClient();
    const addr = (await p.get('/api/wallet/money')).body.depositAddress as `0x${string}`;
    const bsc = chains[97];
    bsc.transfer(USDT, STRANGER, addr, 10n * U18);
    bsc.advance(3);
    await runMoneyJobs(env(), moneyDeps(), 97, { scan: 'all' });
    bsc.give(USDT, HOT, 100n * U18);
    expect((await p.post('/api/wallet/withdrawals', { token: 'USDT', amount: 2 })).status).toBe(200);
    // Hold the first run inside the lease (it asks for the hot wallet's nonce before signing).
    let enter: () => void = () => {};
    let open: () => void = () => {};
    const entered = new Promise<void>((r) => (enter = r));
    const gate = new Promise<void>((r) => (open = r));
    const nonce = bsc.nonce.bind(bsc);
    bsc.nonce = async () => {
      enter();
      await gate;
      return nonce();
    };
    const sentBefore = bsc.broadcasts.length;
    const minute = minuteOf(h.clock.now);
    const first = runMoneyJobs(env(), moneyDeps(), 97, { minute: minute + (scanDue(minute, 97, moneySettings(h.env)!.networks) ? 1 : 0) });
    await entered;
    const second = await runMoneyJobs(env(), moneyDeps(), 97, { scan: 'all' });
    expect(second).toMatchObject({ ran: false, withdrawals: 0 });
    open();
    expect(await first).toMatchObject({ ran: true, withdrawals: 1 });
    bsc.nonce = nonce;
    expect(bsc.broadcasts.length - sentBefore).toBe(1);
    expect(await row(h.db, `SELECT until FROM leases WHERE name = 'money-cron'`)).toEqual({ until: 0 });
  });

  it('a deposit to sweep: one run takes it, the other finds the lease taken; an idle network writes nothing', async () => {
    const { p } = await walletClient();
    const addr = (await p.get('/api/wallet/money')).body.depositAddress as `0x${string}`;
    const op = chains[11155420];
    await runMoneyJobs(env(), moneyDeps(), 11155420, { scan: 'all' });
    op.transfer(USDC, STRANGER, addr, 5n * U18);
    op.give(USDC, addr, 5n * U18);
    op.advance(3);
    await runMoneyJobs(env(), moneyDeps(), 11155420, { scan: 'all' });
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM deposits WHERE chain_id = 11155420 AND to_address = ? AND swept_at IS NULL`, addr)).toEqual({ n: 1 });

    const deps = { now: () => h.clock.now, sleep, sweepChain };
    let open: () => void = () => {};
    const entered = new Promise<void>((r) => (sweepGateEntered = r));
    sweepGate = new Promise<void>((r) => (open = r));
    const first = runSweepJobs(env(), deps, 11155420);
    await entered;
    expect(await runSweepJobs(env(), deps, 11155420)).toMatchObject({ ran: false, swept: 0 });
    open();
    sweepGate = null;
    expect(await first).toMatchObject({ ran: true, swept: 0, lowGas: true });

    // Still waiting for the fee coin: the next run doesn't write the same note again (only its lease).
    meter.reset();
    expect(await runSweepJobs(env(), deps, 11155420)).toMatchObject({ ran: true, lowGas: true });
    expect(meter.log.every((e) => /leases/.test(e.sql))).toBe(true);

    // Another network with nothing to sweep: not even a lease.
    meter.reset();
    expect(await runSweepJobs(env(), deps, 421614)).toEqual({ ran: true, swept: 0 });
    expect(meter.total()).toBe(0);
  });
});
