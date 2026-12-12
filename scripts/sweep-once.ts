// Testnet end-to-end check of the sweeper (docs/money/README.md → 每人專屬儲值地址與歸集).
// 1. The test player wallet (~/.config/gacha-dapp/testnet-player.key) sends test USDT to an
//    account's own deposit address (shared/deposit-address.ts), taking faucet() first if short.
// 2. An in-memory D1 (all migrations) gets that account and the deposit as credited, the way
//    server/money/deposits.ts records it.
// 3. server/money/sweeps.ts processSweeps runs against the real chain with the sweeper wallet
//    (~/.config/gacha-dapp/testnet-sweeper.key): sign, store, broadcast, wait for confirmations.
// Balances before and after and the transaction links are printed; keys never are.
//
//   npx vite-node scripts/sweep-once.ts -- [--account <id>] [--fund <USDT, 0 = send nothing>] [--confirmations <n>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import type { Hex } from 'viem';
import { createPublicClient, createWalletClient, erc20Abi, formatUnits, getAddress, http, parseAbi, parseUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import type { Env } from '../server/env';
import { moneySettings } from '../server/money/config';
import { viemSweepChain } from '../server/money/sweep-chain';
import { processSweeps } from '../server/money/sweeps';
import { depositAddressFor, depositSalt } from '../shared/deposit-address';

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

const deployed = JSON.parse(fs.readFileSync(path.join(root, 'contracts/deposits/address.json'), 'utf8'));
const env = {
  MODE: 'testnet',
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: deployed.sweepTo,
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: '0x06bd0caf16d057f23ec326392996070958c4d260', decimals: 18 }]),
  MONEY_CONFIRMATIONS: opt('confirmations', '3'),
  DEPOSIT_FACTORY: deployed.factory,
  DEPOSIT_FORWARDER: deployed.forwarder,
} as unknown as Env;
const settings = moneySettings(env);
if (!settings?.depositFactory || !settings.depositForwarder) throw new Error('settings');
const usdt = settings.tokens[0];
const hot = settings.depositAddress;
const accountId = opt('account', 'e2e-sweep-1');
const depositAddress = depositAddressFor(settings.depositFactory, settings.depositForwarder, accountId);
const tx = (h: string) => `${settings.explorer}/tx/${h}`;

const rpc = createPublicClient({ chain: bscTestnet, transport: http(settings.rpcUrl) });
const balance = (owner: `0x${string}`) => rpc.readContract({ address: usdt.address, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
async function show(when: string) {
  const [d, h] = await Promise.all([balance(depositAddress), balance(hot)]);
  console.log(`${when}: deposit address ${formatUnits(d, 18)} USDT, withdrawal wallet ${formatUnits(h, 18)} USDT`);
  return { d, h };
}

console.log(`account ${accountId} → deposit address ${depositAddress} (factory ${settings.depositFactory})`);
const before = await show('before');

// 1. The player sends test USDT to the deposit address.
const amount = parseUnits(opt('fund', '5'), 18);
let fundTx: Hex = `0x${'0'.repeat(64)}`;
let fundBlock = 0n;
if (amount > 0n) {
  const player = privateKeyToAccount(key('testnet-player.key'));
  const wallet = createWalletClient({ account: player, chain: bscTestnet, transport: http(settings.rpcUrl) });
  if ((await balance(player.address)) < amount) {
    const h = await wallet.writeContract({ address: usdt.address, abi: parseAbi(['function faucet()']), functionName: 'faucet' });
    await rpc.waitForTransactionReceipt({ hash: h });
    console.log(`player faucet: ${tx(h)}`);
  }
  fundTx = await wallet.writeContract({ address: usdt.address, abi: erc20Abi, functionName: 'transfer', args: [depositAddress, amount] });
  const r = await rpc.waitForTransactionReceipt({ hash: fundTx });
  fundBlock = r.blockNumber;
  console.log(`player ${player.address} sent ${formatUnits(amount, 18)} USDT: ${tx(fundTx)} (${r.status})`);
  await show('after the deposit');
}

// 2. In-memory D1 with the deposit credited.
const mf = new Miniflare({
  modules: true,
  script: 'export default { fetch() { return new Response(null, { status: 404 }); } }',
  d1Databases: { DB: 'sweep-once' },
  compatibilityDate: '2026-08-01',
});
const db = (await mf.getD1Database('DB')) as unknown as D1Database;
const dir = path.join(root, 'migrations');
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  for (const s of sql.split(';')) if (s.trim()) await db.prepare(s.trim()).run();
}
const now = Date.now();
const held = await balance(depositAddress);
await db.batch([
  db.prepare(`INSERT INTO accounts (id, kind, address, display_name, created_at) VALUES (?, 'wallet', ?, ?, ?)`).bind(accountId, getAddress(`0x${'e2'.repeat(20)}`), accountId, now),
  db.prepare(`INSERT INTO deposit_addresses (account_id, chain_id, address, salt, created_at) VALUES (?, 97, ?, ?, ?)`).bind(accountId, depositAddress, depositSalt(accountId), now),
  db
    .prepare(
      `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, to_address, tx_hash, log_index, block_number,
         amount_raw, amount_cents, status, created_at) VALUES ('e2e-deposit', ?, 97, 'USDT', ?, ?, ?, ?, 0, ?, ?, ?, 'credited', ?)`,
    )
    .bind(accountId, usdt.address, hot, depositAddress, fundTx, Number(fundBlock), held.toString(), Number(held / 10n ** 16n), now),
]);

// 3. Sweep with the real sweeper code.
const chain = viemSweepChain(settings, key('testnet-sweeper.key'));
console.log(`sweeper ${chain.sweeperAddress()} has ${formatUnits(await chain.nativeBalance(chain.sweeperAddress()!), 18)} BNB`);
const c = { db, settings, chain, now: () => Date.now() };
for (let i = 0; i < 4; i++) {
  const r = await processSweeps(c, Date.now() + 60_000, sleep);
  const s = await db.prepare(`SELECT status, reason, tx_hash, attempts, fee_wei, moved, block_number FROM sweeps ORDER BY created_at DESC LIMIT 1`).first<Record<string, string>>();
  console.log(`run ${i + 1}:`, JSON.stringify(r), s ? JSON.stringify({ ...s, link: tx(s.tx_hash) }) : '(no sweep)');
  if (!s || s.status === 'done' || s.status === 'failed' || r.lowGas) break;
}
const receiptTx = await db.prepare(`SELECT tx_hash FROM sweeps WHERE status = 'done' ORDER BY created_at DESC LIMIT 1`).first<{ tx_hash: Hex }>();
if (receiptTx) {
  const r = await rpc.getTransactionReceipt({ hash: receiptTx.tx_hash });
  console.log(`sweep gas used ${r.gasUsed}, fee ${formatUnits(r.gasUsed * r.effectiveGasPrice, 18)} BNB`);
}
console.log('deposit row:', JSON.stringify(await db.prepare(`SELECT sweep_id, swept_at FROM deposits WHERE id = 'e2e-deposit'`).first()));
const after = await show('after the sweep');
console.log(`moved to the withdrawal wallet: ${formatUnits(after.h - before.h, 18)} USDT`);
await mf.dispose();
