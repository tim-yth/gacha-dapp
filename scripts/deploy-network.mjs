// Set up one more TEST network for deposits and withdrawals (docs/money/README.md → 多個網路):
// Polygon Amoy (80002), Base Sepolia (84532), Ethereum Sepolia (11155111), Optimism Sepolia (11155420)
// or Arbitrum Sepolia (421614).
//
//   mkdir -p /tmp/solc-build && (cd /tmp/solc-build && npm i solc@0.8.28)
//   SOLC_PATH=/tmp/solc-build/node_modules/solc node scripts/deploy-network.mjs --chain 80002 [--check]
//
// Needs the network's own coin (POL / ETH) on the operator wallet 0x5200…F61B
// (~/.config/gacha-dapp/testnet-operator.key, also the withdrawal wallet). Keys are never printed.
// --check only reads balances and nonces; nothing is sent.
//
// 1. Tops the sweeper wallet (~/.config/gacha-dapp/testnet-sweeper.key) up from the operator.
// 2. Deploys StarBoxDepositFactory from the sweeper as its FIRST transaction on this network, so the
//    factory (and its forwarder) get the same addresses as on BNB Smart Chain testnet and every
//    player's deposit address is the same on every network. Refuses if the sweeper has already sent
//    something here (the addresses would differ).
// 3. Deploys the two test stablecoins (contracts/test-tokens/TestStablecoin.sol, public faucet())
//    from the operator and mints a float to it for paying withdrawals.
// 4. Checks the factory like scripts/deploy-deposits.mjs (owner, sweepTo, addressOf = depositAddressFor,
//    owner-only sweep) and writes contracts/networks/<chainId>.json and the MONEY_CHAINS entry.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPublicClient, createWalletClient, formatEther, getAddress, getContractAddress, http, parseEther, parseUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { arbitrumSepolia, baseSepolia, optimismSepolia, polygonAmoy, sepolia } from 'viem/chains';
import { depositAddressFor, depositSalt } from '../shared/deposit-address.ts';

const NETWORKS = {
  80002: { chain: polygonAmoy, rpc: 'https://polygon-amoy-bor-rpc.publicnode.com', sweeperFloat: '0.02', operatorMin: '0.12', confirmations: 30 },
  84532: { chain: baseSepolia, rpc: 'https://base-sepolia-rpc.publicnode.com', sweeperFloat: '0.01', operatorMin: '0.005', confirmations: 20 },
  11155111: { chain: sepolia, rpc: 'https://ethereum-sepolia-rpc.publicnode.com', sweeperFloat: '0.01', operatorMin: '0.03', confirmations: 12 },
  11155420: { chain: optimismSepolia, rpc: 'https://optimism-sepolia-rpc.publicnode.com', sweeperFloat: '0.01', operatorMin: '0.005', confirmations: 20 },
  421614: { chain: arbitrumSepolia, rpc: 'https://arbitrum-sepolia-rpc.publicnode.com', sweeperFloat: '0.01', operatorMin: '0.005', confirmations: 40 },
};

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const chainId = Number(arg('--chain'));
const net = NETWORKS[chainId];
if (!net) {
  console.error(`usage: node scripts/deploy-network.mjs --chain ${Object.keys(NETWORKS).join('|')} [--check]`);
  process.exit(1);
}
const checkOnly = process.argv.includes('--check');
const symbol = net.chain.nativeCurrency.symbol;

// ---- compile (same compiler settings as the BNB Smart Chain testnet deployments) ----
const require = createRequire(import.meta.url);
const solc = require(process.env.SOLC_PATH || 'solc');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
function compile(file) {
  const out = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: 'Solidity',
        sources: { [path.basename(file)]: { content: fs.readFileSync(path.join(root, file), 'utf8') } },
        settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
      }),
    ),
  );
  const errors = (out.errors ?? []).filter((e) => e.severity === 'error');
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
  return out.contracts[path.basename(file)];
}
const deposits = compile('contracts/deposits/StarBoxDeposits.sol');
const factoryArt = deposits.StarBoxDepositFactory;
const forwarderArt = deposits.StarBoxDepositForwarder;
const tokenArt = compile('contracts/test-tokens/TestStablecoin.sol').TestStablecoin;

// ---- wallets and the network ----
const CONFIG = path.join(os.homedir(), '.config/gacha-dapp');
const readKey = (f) => privateKeyToAccount(fs.readFileSync(path.join(CONFIG, f), 'utf8').trim());
const operator = readKey('testnet-operator.key');
const sweeper = readKey('testnet-sweeper.key');
const bscDeposits = JSON.parse(fs.readFileSync(path.join(root, 'contracts/deposits/address.json'), 'utf8'));
if (!eqAddr(bscDeposits.owner, sweeper.address)) throw new Error('the sweeper key is not the BNB testnet factory owner');
if (!eqAddr(bscDeposits.sweepTo, operator.address)) throw new Error('the operator key is not the BNB testnet sweepTo wallet');

const transport = http(process.env.RPC_URL || net.rpc, { retryCount: 3, timeout: 30_000 });
const pub = createPublicClient({ chain: net.chain, transport });
if ((await pub.getChainId()) !== chainId) throw new Error(`RPC is not chain ${chainId}; refusing to continue`);
const opWallet = createWalletClient({ chain: net.chain, transport, account: operator });
const swWallet = createWalletClient({ chain: net.chain, transport, account: sweeper });

const OUT_DIR = path.join(root, 'contracts/networks');
const OUT_FILE = path.join(OUT_DIR, `${chainId}.json`);
const info = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) : { chainId, name: net.chain.name };
const save = () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(info, null, 2) + '\n');
};

function eqAddr(a, b) {
  return String(a).toLowerCase() === String(b).toLowerCase();
}

const [opGas, swGas, swNonce] = await Promise.all([
  pub.getBalance({ address: operator.address }),
  pub.getBalance({ address: sweeper.address }),
  pub.getTransactionCount({ address: sweeper.address }),
]);
const expectedFactory = getContractAddress({ from: sweeper.address, nonce: 0n });
console.log(`${net.chain.name} (${chainId})`);
console.log(`operator ${operator.address} · ${formatEther(opGas)} ${symbol}`);
console.log(`sweeper  ${sweeper.address} · ${formatEther(swGas)} ${symbol} · nonce ${swNonce}`);
console.log(`factory at the sweeper's first transaction: ${expectedFactory} (BNB testnet: ${bscDeposits.factory})`);
if (!eqAddr(expectedFactory, bscDeposits.factory)) throw new Error('the BNB testnet factory was not the sweeper first transaction');
if (checkOnly) process.exit(0);

// ---- 1 + 2. the deposit factory, as the sweeper's first transaction here ----
if (!info.factory) {
  if (swNonce !== 0) throw new Error(`the sweeper has already sent ${swNonce} transaction(s) on this network; the factory address would differ`);
  const gasPrice = await pub.getGasPrice();
  const deployGas = await pub.estimateGas({ account: sweeper.address, data: `0x${factoryArt.evm.bytecode.object}${operator.address.slice(2).toLowerCase().padStart(64, '0')}` });
  // The deploy with room, plus sweeps later.
  const want = (deployGas * gasPrice * 15n) / 10n + parseEther(net.sweeperFloat);
  if (swGas < want) {
    const send = want - swGas;
    if (opGas < send + parseEther(net.operatorMin)) throw new Error(`operator has only ${formatEther(opGas)} ${symbol}; needs ${formatEther(send + parseEther(net.operatorMin))}`);
    const hash = await opWallet.sendTransaction({ to: sweeper.address, value: send });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`funding the sweeper failed: ${hash}`);
    console.log(`funded the sweeper with ${formatEther(send)} ${symbol} (${hash})`);
  }
  const hash = await swWallet.deployContract({ abi: factoryArt.abi, bytecode: `0x${factoryArt.evm.bytecode.object}`, args: [operator.address], nonce: 0 });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`factory deploy failed: ${hash}`);
  const forwarder = await pub.readContract({ address: r.contractAddress, abi: factoryArt.abi, functionName: 'implementation' });
  Object.assign(info, {
    factory: getAddress(r.contractAddress),
    forwarder: getAddress(forwarder),
    owner: sweeper.address,
    sweepTo: operator.address,
    factoryTx: hash,
    factoryBlock: Number(r.blockNumber),
  });
  save();
  console.log(`StarBoxDepositFactory ${info.factory} · forwarder ${info.forwarder} (${hash})`);
} else {
  console.log(`StarBoxDepositFactory already deployed: ${info.factory}`);
}
if (!eqAddr(info.factory, bscDeposits.factory) || !eqAddr(info.forwarder, bscDeposits.forwarder)) {
  throw new Error(`factory/forwarder differ from BNB testnet (${info.factory} / ${info.forwarder})`);
}

// ---- 3. the test stablecoins ----
const FLOAT = parseUnits('100000', 18);
info.tokens ??= [];
for (const [name, sym] of [['StarBox Test USDT', 'USDT'], ['StarBox Test USDC', 'USDC']]) {
  if (info.tokens.some((t) => t.symbol === sym)) {
    console.log(`${sym} already deployed: ${info.tokens.find((t) => t.symbol === sym).address}`);
    continue;
  }
  const hash = await opWallet.deployContract({ abi: tokenArt.abi, bytecode: `0x${tokenArt.evm.bytecode.object}`, args: [name, sym] });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`${sym} deploy failed: ${hash}`);
  const mint = await opWallet.writeContract({ address: r.contractAddress, abi: tokenArt.abi, functionName: 'mint', args: [operator.address, FLOAT] });
  const m = await pub.waitForTransactionReceipt({ hash: mint });
  if (m.status !== 'success') throw new Error(`${sym} mint failed: ${mint}`);
  info.tokens.push({ symbol: sym, address: getAddress(r.contractAddress), decimals: 18 });
  save();
  console.log(`${sym}: ${r.contractAddress} (minted ${formatEther(FLOAT)} to the operator)`);
}

// ---- 4. checks (nothing is sent) ----
const read = (functionName, args = []) => pub.readContract({ address: info.factory, abi: factoryArt.abi, functionName, args });
if (!eqAddr(await read('owner'), sweeper.address)) throw new Error('owner() is not the sweeper wallet');
if (!eqAddr(await read('sweepTo'), operator.address)) throw new Error('sweepTo() is not the withdrawal wallet');
if (!eqAddr(await read('implementation'), info.forwarder)) throw new Error('implementation() differs');
const fwdFactory = await pub.readContract({ address: info.forwarder, abi: forwarderArt.abi, functionName: 'factory' });
if (!eqAddr(fwdFactory, info.factory)) throw new Error('forwarder.factory() is not the factory');
for (const accountId of ['acct-1', '00000000-0000-0000-0000-000000000000', crypto.randomUUID()]) {
  const onChain = await read('addressOf', [depositSalt(accountId)]);
  if (onChain !== depositAddressFor(info.factory, info.forwarder, accountId)) throw new Error(`addressOf mismatch for ${accountId}`);
}
await pub.simulateContract({ account: sweeper, address: info.factory, abi: factoryArt.abi, functionName: 'sweep', args: [[depositSalt('acct-1')], []] });
const blocked = await pub
  .simulateContract({ account: operator.address, address: info.factory, abi: factoryArt.abi, functionName: 'sweep', args: [[depositSalt('acct-1')], []] })
  .then(() => false, () => true);
if (!blocked) throw new Error('sweep() is not owner-only');
for (const t of info.tokens) {
  const bal = await pub.readContract({ address: t.address, abi: tokenArt.abi, functionName: 'balanceOf', args: [operator.address] });
  console.log(`operator ${t.symbol} ${formatEther(bal)}`);
}
console.log('owner() ✓ · sweepTo() ✓ · forwarder.factory() ✓ · addressOf = depositAddressFor ✓ · sweep() owner-only ✓');

const entry = { chainId, tokens: info.tokens, depositFactory: info.factory, depositForwarder: info.forwarder, confirmations: net.confirmations };
console.log(`\nMONEY_CHAINS entry:\n${JSON.stringify(entry)}`);
