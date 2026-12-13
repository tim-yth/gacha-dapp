// End-to-end check of the money code on one real test network, before it is opened to players
// (docs/money/README.md → 多個網路 / TRON). Runs the server code against the chain with an
// in-memory D1 (all migrations):
// 1. the network check (verify.ts: chain id, token decimals, deposit factory);
// 2. an account gets its deposit address; the withdrawal wallet (operator) sends test USDT there with
//    the chain client's signTransfer + broadcast (the path every withdrawal takes);
// 3. the deposit scan (scanDeposits, as the cron runs it) finds and credits it;
// 4. processSweeps moves it back to the withdrawal wallet with the sweeper (deploys the address's clone);
// 5. processWithdrawals pays a 1 USDT withdrawal to the sweeper's account and waits for its confirmations.
// Settings come from contracts/networks/<chainId>.json (scripts/deploy-network.mjs / deploy-tron.mjs).
// Balances and explorer links are printed; keys never are.
//
//   npx vite-node scripts/network-e2e.ts -- --chain 84532 [--account <id>] [--fund 2] [--confirmations <n>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import { formatUnits, parseUnits } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { Env } from '../server/env';
import { moneyChain, moneySweepChain } from '../server/money/clients';
import { moneySettings, networkSettings, showAddress, txUrl } from '../server/money/config';
import type { MoneyCtx } from '../server/money/deposits';
import { initPersonalCursors, scanDeposits } from '../server/money/deposits';
import { ensureDepositAddress } from '../server/money/addresses';
import { processSweeps } from '../server/money/sweeps';
import { verifyNetwork } from '../server/money/verify';
import { processWithdrawals } from '../server/money/withdrawals';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const key = (file: string) => {
  const k = fs.readFileSync(path.join(os.homedir(), '.config/gacha-dapp', file), 'utf8').trim();
  return (k.startsWith('0x') ? k : `0x${k}`) as Hex;
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const chainId = Number(opt('chain', ''));
const file = path.join(root, `contracts/networks/${chainId}.json`);
if (!fs.existsSync(file)) throw new Error(`no ${file}: deploy the network first`);
const deployed = JSON.parse(fs.readFileSync(file, 'utf8'));
const tron = chainId === 3448148188;
const tokens = tron ? [{ symbol: 'USDT', address: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf', decimals: 6 }] : deployed.tokens.slice(0, 1);
const operator = privateKeyToAccount(key('testnet-operator.key')).address;
const env = {
  MODE: 'testnet',
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: operator,
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: '0x06bd0caf16d057f23ec326392996070958c4d260', decimals: 18 }]),
  MONEY_MIN_DEPOSIT: '1',
  MONEY_CHAINS: JSON.stringify([
    { chainId, tokens, depositFactory: deployed.factory, depositForwarder: deployed.forwarder, ...(opt('confirmations', '') ? { confirmations: Number(opt('confirmations', '')) } : {}) },
  ]),
} as unknown as Env;
const main = moneySettings(env);
if (!main) throw new Error('settings rejected (see the [money] settings log line)');
const settings = networkSettings(main, chainId)!;
const usdt = settings.tokens[0];
const link = (h: string) => txUrl(settings, h);
const amountUnits = (v: bigint) => formatUnits(v, usdt.decimals);

const hotChain = moneyChain(settings, key('testnet-operator.key'));
const sweepChain = moneySweepChain(settings, key('testnet-sweeper.key'));
const sweeper = sweepChain.sweeperAddress()!;

// In-memory D1 with every migration.
const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response(null, { status: 404 }); } }', d1Databases: { DB: 'network-e2e' }, compatibilityDate: '2026-08-01' });
const db = (await mf.getD1Database('DB')) as unknown as D1Database;
for (const f of fs.readdirSync(path.join(root, 'migrations')).filter((x) => x.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(root, 'migrations', f), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  for (const s of sql.split(';')) if (s.trim()) await db.prepare(s.trim()).run();
}
const m: MoneyCtx = { db, settings, chain: hotChain, now: () => Date.now() };
let failed = false;
const step = (ok: boolean, text: string) => {
  console.log(`${ok ? '✓' : '✗'} ${text}`);
  if (!ok) failed = true;
};

try {
  // 1. Network check.
  await verifyNetwork(m);
  step(true, `network check: chain ${settings.chainId} (${settings.chainName}), ${usdt.symbol} ${usdt.decimals} decimals, factory ${showAddress(settings, settings.depositFactory!)}`);
  const native = async (a: `0x${string}`) => formatUnits(await hotChain.nativeBalance(a), settings.nativeDecimals);
  console.log(`  withdrawal wallet ${showAddress(settings, operator)}: ${await native(operator)} ${settings.nativeSymbol}, ${amountUnits(await hotChain.tokenBalance(usdt.address, operator))} ${usdt.symbol}`);
  console.log(`  sweeper ${showAddress(settings, sweeper)}: ${await native(sweeper)} ${settings.nativeSymbol}`);

  // 2. An account, its deposit address, and a transfer to it.
  const accountId = opt('account', `e2e-${chainId}-${Date.now()}`);
  await db
    .prepare(`INSERT INTO accounts (id, kind, address, google_sub, email, display_name, created_at) VALUES (?, 'google', NULL, ?, ?, ?, ?)`)
    .bind(accountId, accountId, `${accountId}@e2e.test`, accountId, Date.now())
    .run();
  const depositAddress = (await ensureDepositAddress(m, accountId))!;
  await initPersonalCursors(m);
  console.log(`  account ${accountId} → deposit address ${showAddress(settings, depositAddress)}`);
  const amount = parseUnits(opt('fund', '2'), usdt.decimals);
  const fund = await hotChain.signTransfer(usdt.address, depositAddress, amount, await hotChain.nonce(operator));
  await hotChain.broadcast(fund.raw);
  let r = null;
  for (let i = 0; i < 60 && !r; i++) {
    await sleep(3000);
    r = await hotChain.receipt(fund.hash);
  }
  step(r?.status === 'success' && r.transfers.some((t) => t.to.toLowerCase() === depositAddress.toLowerCase() && t.value === amount), `sent ${amountUnits(amount)} ${usdt.symbol} to the deposit address: ${link(fund.hash)}`);

  // 3. The scan credits it once it has enough confirmations.
  let credited = null;
  for (let i = 0; i < 60 && !credited; i++) {
    await scanDeposits(m);
    credited = await db.prepare(`SELECT amount_cents, status FROM deposits WHERE account_id = ? AND chain_id = ?`).bind(accountId, chainId).first<{ amount_cents: number; status: string }>();
    if (!credited) await sleep(5000);
  }
  const balance = await db.prepare(`SELECT balance_cents FROM accounts WHERE id = ?`).bind(accountId).first<{ balance_cents: number }>();
  step(credited?.status === 'credited' && credited.amount_cents === Number(opt('fund', '2')) * 100, `deposit scan credited ${credited ? credited.amount_cents / 100 : 0} USDT (${settings.confirmations} confirmations); balance ${(balance?.balance_cents ?? 0) / 100}`);

  // 4. Sweep it back to the withdrawal wallet.
  const c = { db, settings, chain: sweepChain, now: () => Date.now() };
  let sweep = null;
  for (let i = 0; i < 10; i++) {
    const run = await processSweeps(c, Date.now() + 60_000, sleep);
    sweep = await db.prepare(`SELECT status, reason, tx_hash FROM sweeps ORDER BY created_at DESC LIMIT 1`).first<{ status: string; reason: string | null; tx_hash: string }>();
    if (run.lowGas) console.log(`  sweeper short of ${settings.nativeSymbol}`);
    if (!sweep || sweep.status === 'done' || sweep.status === 'failed' || run.lowGas) break;
  }
  const swept = await db.prepare(`SELECT swept_at FROM deposits WHERE account_id = ?`).bind(accountId).first<{ swept_at: number | null }>();
  step(sweep?.status === 'done' && !!swept?.swept_at && (await hotChain.tokenBalance(usdt.address, depositAddress)) === 0n, `swept to the withdrawal wallet: ${sweep ? `${sweep.status} ${link(sweep.tx_hash)}` : 'no sweep'}${sweep?.reason ? ` (${sweep.reason})` : ''}`);

  // 5. A 1 USDT withdrawal to the sweeper's account.
  const raw = parseUnits('1', usdt.decimals);
  await db
    .prepare(
      `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, created_at, updated_at)
       VALUES ('e2e-withdrawal', ?, ?, ?, ?, ?, 100, ?, 'queued', ?, ?)`,
    )
    .bind(accountId, chainId, usdt.symbol, usdt.address, sweeper, raw.toString(), Date.now(), Date.now())
    .run();
  const before = await hotChain.tokenBalance(usdt.address, sweeper);
  let w = null;
  for (let i = 0; i < 10; i++) {
    await processWithdrawals(m, Date.now() + 60_000, sleep);
    w = await db.prepare(`SELECT status, reason, tx_hash FROM withdrawals WHERE id = 'e2e-withdrawal'`).first<{ status: string; reason: string | null; tx_hash: string | null }>();
    if (w?.status === 'done' || w?.status === 'failed' || w?.status === 'review') break;
  }
  const got = (await hotChain.tokenBalance(usdt.address, sweeper)) - before;
  step(w?.status === 'done' && got === raw, `withdrawal paid ${amountUnits(got)} ${usdt.symbol}: ${w?.status}${w?.tx_hash ? ` ${link(w.tx_hash)}` : ''}${w?.reason ? ` (${w.reason})` : ''}`);
} catch (e) {
  step(false, `stopped: ${e instanceof Error ? e.message : String(e)}`);
} finally {
  await mf.dispose();
}
console.log(failed ? '\nFAILED — do not open this network yet.' : '\nAll steps passed.');
process.exit(failed ? 1 : 0);
