// Set up the TRON Nile TEST network for deposits and withdrawals (docs/money/README.md → TRON).
//
//   mkdir -p /tmp/solc-build && (cd /tmp/solc-build && npm i solc@0.8.28)
//   mkdir -p /tmp/tron-build && (cd /tmp/tron-build && npm i tronweb@6)
//   SOLC_PATH=/tmp/solc-build/node_modules/solc TRONWEB_PATH=/tmp/tron-build/node_modules/tronweb \
//     npx vite-node scripts/deploy-tron.mjs -- [--check]
//
// The same keys as on the EVM test networks (~/.config/gacha-dapp/testnet-operator.key = withdrawal
// wallet, testnet-sweeper.key = factory owner); on TRON their accounts are the "T…" forms of the same
// 20 bytes. The operator needs Nile TRX (and test USDT for paying withdrawals) from
// https://nileex.io/join/getJoinPage. Keys are never printed. --check only reads balances.
//
// 1. Sends the sweeper TRX for energy from the operator (that also activates its account).
// 2. Deploys StarBoxDepositFactory (contracts/deposits/StarBoxDepositsTron.sol, evmVersion paris) from
//    the sweeper with sweepTo = the operator; callers pay all energy (userFeePercentage 100).
// 3. Checks owner(), sweepTo(), forwarder.factory(), that addressOf() equals shared/tron.ts
//    tronDepositAddressFor for several accounts, and that sweep() is owner-only (constant calls).
// 4. Writes contracts/networks/3448148188.json and prints the MONEY_CHAINS entry (Nile's official test
//    USDT TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf, 6 decimals).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { depositSalt } from '../shared/deposit-address.ts';
import { fromTron, toTron, tronDepositAddressFor } from '../shared/tron.ts';

const CHAIN_ID = 3448148188;
const FULL_HOST = process.env.TRON_FULL_HOST || 'https://nile.trongrid.io';
const USDT = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
const SWEEPER_FLOAT_TRX = 300;
const checkOnly = process.argv.includes('--check');

const require = createRequire(import.meta.url);
const solc = require(process.env.SOLC_PATH || 'solc');
const { TronWeb } = await import(path.join(process.env.TRONWEB_PATH || '/tmp/tron-build/node_modules/tronweb', 'lib/esm/index.js'));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// ---- compile ----
const out = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { 'StarBoxDepositsTron.sol': { content: fs.readFileSync(path.join(root, 'contracts/deposits/StarBoxDepositsTron.sol'), 'utf8') } },
      settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
    }),
  ),
);
const errors = (out.errors ?? []).filter((e) => e.severity === 'error');
if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
const factoryArt = out.contracts['StarBoxDepositsTron.sol'].StarBoxDepositFactory;
const forwarderArt = out.contracts['StarBoxDepositsTron.sol'].StarBoxDepositForwarder;

// ---- wallets ----
const CONFIG = path.join(os.homedir(), '.config/gacha-dapp');
const readKey = (f) => {
  const k = fs.readFileSync(path.join(CONFIG, f), 'utf8').trim();
  return k.startsWith('0x') ? k.slice(2) : k;
};
const operatorKey = readKey('testnet-operator.key');
const sweeperKey = readKey('testnet-sweeper.key');
const operator = toTron(privateKeyToAccount(`0x${operatorKey}`).address);
const sweeper = toTron(privateKeyToAccount(`0x${sweeperKey}`).address);
const tw = new TronWeb({ fullHost: FULL_HOST });
// Constant (read-only) calls need an account to call from.
tw.setAddress(sweeper);

const trx = async (a) => (await tw.trx.getBalance(a)) / 1e6;
const usdt = async (a) => {
  const c = await tw.contract().at(USDT);
  return Number(await c.balanceOf(a).call({ from: a })) / 1e6;
};
console.log(`TRON Nile (${CHAIN_ID}) via ${FULL_HOST}`);
console.log(`operator ${operator} · ${await trx(operator)} TRX · ${await usdt(operator).catch(() => '?')} USDT`);
console.log(`sweeper  ${sweeper} · ${await trx(sweeper)} TRX`);
if (checkOnly) process.exit(0);

const OUT_DIR = path.join(root, 'contracts/networks');
const OUT_FILE = path.join(OUT_DIR, `${CHAIN_ID}.json`);
const info = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) : { chainId: CHAIN_ID, name: 'TRON Nile' };
const save = () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(info, null, 2) + '\n');
};

async function waitFor(txid) {
  for (let i = 0; i < 40; i++) {
    const r = await tw.trx.getTransactionInfo(txid).catch(() => ({}));
    if (r && r.id) {
      if (r.receipt?.result && r.receipt.result !== 'SUCCESS') throw new Error(`${txid}: ${r.receipt.result}`);
      return r;
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
  throw new Error(`${txid}: not confirmed in time`);
}

// ---- 1. TRX for the sweeper ----
if ((await trx(sweeper)) < SWEEPER_FLOAT_TRX / 2) {
  const tx = await tw.transactionBuilder.sendTrx(sweeper, SWEEPER_FLOAT_TRX * 1e6, operator);
  const signed = await tw.trx.sign(tx, operatorKey);
  const sent = await tw.trx.sendRawTransaction(signed);
  if (!sent.result) throw new Error(`funding the sweeper failed: ${JSON.stringify(sent)}`);
  await waitFor(signed.txID);
  console.log(`sent the sweeper ${SWEEPER_FLOAT_TRX} TRX (${signed.txID})`);
}

// ---- 2. the factory ----
if (!info.factory) {
  const tx = await tw.transactionBuilder.createSmartContract(
    {
      abi: factoryArt.abi,
      bytecode: factoryArt.evm.bytecode.object,
      parameters: [fromTron(operator)],
      feeLimit: 2_000_000_000,
      callValue: 0,
      userFeePercentage: 100,
      originEnergyLimit: 10_000_000,
      name: 'StarBoxDepositFactory',
    },
    sweeper,
  );
  const signed = await tw.trx.sign(tx, sweeperKey);
  const sent = await tw.trx.sendRawTransaction(signed);
  if (!sent.result) throw new Error(`factory deploy failed: ${JSON.stringify(sent)}`);
  const r = await waitFor(signed.txID);
  const factory = tw.address.fromHex(r.contract_address);
  // Saved before anything else is read, so a failing read never loses a deployed factory.
  Object.assign(info, { factory, owner: sweeper, sweepTo: operator, factoryTx: signed.txID, factoryBlock: r.blockNumber });
  save();
  const c = await tw.contract(factoryArt.abi, factory);
  const forwarder = tw.address.fromHex(await c.implementation().call());
  Object.assign(info, { factory, forwarder, owner: sweeper, sweepTo: operator, factoryTx: signed.txID, factoryBlock: r.blockNumber });
  save();
  console.log(`StarBoxDepositFactory ${factory} · forwarder ${forwarder} (${signed.txID})`);
} else {
  console.log(`StarBoxDepositFactory already deployed: ${info.factory}`);
}
if (!info.forwarder) {
  const c = await tw.contract(factoryArt.abi, info.factory);
  info.forwarder = tw.address.fromHex(await c.implementation().call());
  save();
}

// ---- 3. checks ----
const c = await tw.contract(factoryArt.abi, info.factory);
const asTron = (hex) => tw.address.fromHex(hex.startsWith('41') ? hex : `41${hex.replace(/^0x/, '')}`);
if (asTron(await c.owner().call()) !== sweeper) throw new Error('owner() is not the sweeper');
if (asTron(await c.sweepTo().call()) !== operator) throw new Error('sweepTo() is not the operator');
if (asTron(await c.implementation().call()) !== info.forwarder) throw new Error('implementation() differs');
const fwd = await tw.contract(forwarderArt.abi, info.forwarder);
if (asTron(await fwd.factory().call()) !== info.factory) throw new Error('forwarder.factory() is not the factory');
for (const accountId of ['acct-1', '00000000-0000-0000-0000-000000000000', crypto.randomUUID()]) {
  const onChain = asTron(await c.addressOf(depositSalt(accountId)).call());
  const offChain = toTron(tronDepositAddressFor(fromTron(info.factory), fromTron(info.forwarder), accountId));
  if (onChain !== offChain) throw new Error(`addressOf mismatch for ${accountId}: ${onChain} vs ${offChain}`);
}
// sweep() as the owner runs; as anyone else it reverts (TronWeb throws on a reverted constant call).
const sweepAs = (from) =>
  tw.transactionBuilder.triggerConstantContract(info.factory, 'sweep(bytes32[],address[])', {}, [{ type: 'bytes32[]', value: [depositSalt('acct-1')] }, { type: 'address[]', value: [] }], from);
const asOwner = await sweepAs(sweeper);
if (!asOwner.result?.result) throw new Error(`sweep() as the owner fails: ${JSON.stringify(asOwner.result)}`);
const otherReverted = await sweepAs(operator).then(
  (r) => !r.result?.result || /revert/i.test(String(r.result?.message ?? '')),
  (e) => /revert/i.test(String(e?.message ?? e)),
);
if (!otherReverted) throw new Error('sweep() is not owner-only');
console.log('owner() ✓ · sweepTo() ✓ · forwarder.factory() ✓ · addressOf = tronDepositAddressFor ✓ · sweep() owner-only ✓');

const entry = {
  chainId: CHAIN_ID,
  tokens: [{ symbol: 'USDT', address: USDT, decimals: 6 }],
  depositFactory: info.factory,
  depositForwarder: info.forwarder,
  confirmations: 20,
};
console.log(`\nMONEY_CHAINS entry:\n${JSON.stringify(entry)}`);
