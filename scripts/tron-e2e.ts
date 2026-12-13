// TRON Nile end-to-end check of the money code on the real network (docs/money/README.md → TRON):
// 1. the withdrawal wallet (operator) sends test USDT to an account's TRON deposit address with
//    server/money/tron-chain.ts (signTransfer + broadcast: the same path a withdrawal takes);
// 2. an in-memory D1 (all migrations) gets that account and the deposit as credited;
// 3. server/money/sweeps.ts processSweeps sweeps it back with the sweeper (clone deployed on the TVM,
//    flush judged by balance, Swept read back through the JSON-RPC receipt);
// 4. server/money/withdrawals.ts processWithdrawals pays a 1 USDT withdrawal to the sweeper's account
//    and waits for its confirmations.
// The network check (verify.ts) runs first. Balances and tronscan links are printed; keys never are.
//
//   npx vite-node scripts/tron-e2e.ts -- [--account <id>] [--fund 2]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import { formatUnits, getAddress, parseUnits } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { Env } from '../server/env';
import { moneySettings, networkSettings, personalAddressFor, showAddress, txUrl } from '../server/money/config';
import type { MoneyCtx } from '../server/money/deposits';
import { tronChain, tronSweepChain } from '../server/money/tron-chain';
import { processSweeps } from '../server/money/sweeps';
import { verifyNetwork } from '../server/money/verify';
import { processWithdrawals } from '../server/money/withdrawals';
import { depositSalt } from '../shared/deposit-address';

const NILE = 3448148188;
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

const deployed = JSON.parse(fs.readFileSync(path.join(root, 'contracts/networks/3448148188.json'), 'utf8'));
const operator = privateKeyToAccount(key('testnet-operator.key')).address;
const env = {
  MODE: 'testnet',
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: operator,
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: '0x06bd0caf16d057f23ec326392996070958c4d260', decimals: 18 }]),
  MONEY_MIN_WITHDRAW: '1',
  MONEY_CHAINS: JSON.stringify([
    { chainId: NILE, tokens: [{ symbol: 'USDT', address: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf', decimals: 6 }], depositFactory: deployed.factory, depositForwarder: deployed.forwarder, confirmations: Number(opt('confirmations', '20')) },
  ]),
} as unknown as Env;
const settings = networkSettings(moneySettings(env)!, NILE)!;
const usdt = settings.tokens[0];
const accountId = opt('account', 'e2e-tron-1');
const depositAddress = personalAddressFor(settings, accountId);
const link = (h: string) => txUrl(settings, h);

const hotChain = tronChain(settings, key('testnet-operator.key'));
const sweepChain = tronSweepChain(settings, key('testnet-sweeper.key'));
const sweeper = sweepChain.sweeperAddress()!;
const show = async (when: string) => {
  const [d, h] = await Promise.all([hotChain.tokenBalance(usdt.address, depositAddress), hotChain.tokenBalance(usdt.address, operator)]);
  console.log(`${when}: deposit address ${formatUnits(d, 6)} USDT, withdrawal wallet ${formatUnits(h, 6)} USDT`);
  return { d, h };
};

const ctxDb = await (async () => {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response(null, { status: 404 }); } }', d1Databases: { DB: 'tron-e2e' }, compatibilityDate: '2026-08-01' });
  const db = (await mf.getD1Database('DB')) as unknown as D1Database;
  const dir = path.join(root, 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
    for (const s of sql.split(';')) if (s.trim()) await db.prepare(s.trim()).run();
  }
  return { mf, db };
})();
const { db } = ctxDb;
const m: MoneyCtx = { db, settings, chain: hotChain, now: () => Date.now() };

await verifyNetwork(m);
console.log(`network check ✓ (chain ${settings.chainId}, USDT ${usdt.decimals} decimals, factory ${showAddress(settings, settings.depositFactory!)})`);
console.log(`account ${accountId} → deposit address ${showAddress(settings, depositAddress)}`);
console.log(`withdrawal wallet ${showAddress(settings, operator)} · ${formatUnits(await hotChain.nativeBalance(operator), 6)} TRX; sweeper ${showAddress(settings, sweeper)} · ${formatUnits(await sweepChain.nativeBalance(sweeper), 6)} TRX`);
const before = await show('before');

// 1. Send USDT to the deposit address the way a withdrawal is paid.
const amount = parseUnits(opt('fund', '2'), 6);
const fund = await hotChain.signTransfer(usdt.address, depositAddress, amount, 0);
await hotChain.broadcast(fund.raw);
console.log(`sent ${formatUnits(amount, 6)} USDT to the deposit address: ${link(fund.hash)}`);
let fundReceipt = null;
for (let i = 0; i < 40 && !fundReceipt; i++) {
  await sleep(3000);
  fundReceipt = await hotChain.receipt(fund.hash);
}
if (!fundReceipt || fundReceipt.status !== 'success') throw new Error(`deposit transfer: ${fundReceipt?.status ?? 'not mined'}`);
console.log(`mined in block ${fundReceipt.blockNumber}; Transfer logs: ${fundReceipt.transfers.length}`);
await show('after the deposit');

// 2. The deposit, credited.
const now = Date.now();
await db.batch([
  db.prepare(`INSERT INTO accounts (id, kind, address, display_name, created_at, balance_cents) VALUES (?, 'wallet', ?, ?, ?, 10000)`).bind(accountId, getAddress(`0x${'e3'.repeat(20)}`), accountId, now),
  db.prepare(`INSERT INTO deposit_addresses (account_id, chain_id, address, salt, created_at) VALUES (?, ?, ?, ?, ?)`).bind(accountId, NILE, depositAddress, depositSalt(accountId), now),
  db
    .prepare(
      `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, to_address, tx_hash, log_index, block_number,
         amount_raw, amount_cents, status, created_at) VALUES ('e2e-deposit', ?, ?, 'USDT', ?, ?, ?, ?, 0, ?, ?, ?, 'credited', ?)`,
    )
    .bind(accountId, NILE, usdt.address, operator, depositAddress, fund.hash, fundReceipt.blockNumber, amount.toString(), Number(amount / 10_000n), now),
]);

// 3. Sweep it back.
const c = { db, settings, chain: sweepChain, now: () => Date.now() };
for (let i = 0; i < 6; i++) {
  const r = await processSweeps(c, Date.now() + 60_000, sleep);
  const s = await db.prepare(`SELECT status, reason, tx_hash, fee_wei, moved FROM sweeps ORDER BY created_at DESC LIMIT 1`).first<Record<string, string>>();
  console.log(`sweep run ${i + 1}:`, JSON.stringify(r), s ? JSON.stringify({ ...s, link: link(s.tx_hash) }) : '(no sweep)');
  if (!s || s.status === 'done' || s.status === 'failed' || r.lowGas) break;
}
await show('after the sweep');

// 4. A 1 USDT withdrawal to the sweeper's account.
await db
  .prepare(
    `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, created_at, updated_at)
     VALUES ('e2e-withdrawal', ?, ?, 'USDT', ?, ?, 100, '1000000', 'queued', ?, ?)`,
  )
  .bind(accountId, NILE, usdt.address, sweeper, Date.now(), Date.now())
  .run();
for (let i = 0; i < 6; i++) {
  const n = await processWithdrawals(m, Date.now() + 60_000, sleep);
  const w = await db.prepare(`SELECT status, reason, tx_hash FROM withdrawals WHERE id = 'e2e-withdrawal'`).first<Record<string, string>>();
  console.log(`withdrawal run ${i + 1}: finished ${n}`, JSON.stringify({ ...w, link: w?.tx_hash ? link(w.tx_hash) : null }));
  if (w?.status === 'done' || w?.status === 'failed') break;
}
console.log(`sweeper now holds ${formatUnits(await hotChain.tokenBalance(usdt.address, sweeper), 6)} USDT`);
console.log(`withdrawal wallet change: ${formatUnits((await show('end')).h - before.h, 6)} USDT (−fund +sweep −1)`);
await ctxDb.mf.dispose();
