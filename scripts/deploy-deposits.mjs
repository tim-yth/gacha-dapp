// Deploy StarBoxDepositFactory (contracts/deposits/StarBoxDeposits.sol) to BNB Smart Chain TESTNET
// from a dedicated sweeper wallet, so its nonces never collide with withdrawals (hot wallet) or
// anchoring (anchor wallet).
//
//   mkdir -p /tmp/solc-build && (cd /tmp/solc-build && npm i solc@0.8.28)
//   SOLC_PATH=/tmp/solc-build/node_modules/solc node scripts/deploy-deposits.mjs [--compile-only] [--redeploy]
//
// 1. Creates the sweeper wallet key in ~/.config/gacha-dapp/testnet-sweeper.key (mode 600) if it
//    doesn't exist yet. Keys are never printed.
// 2. Tops the sweeper wallet up to 0.02 test BNB from the testnet operator wallet
//    (~/.config/gacha-dapp/testnet-operator.key) when it holds less than 0.01.
// 3. Deploys the factory from the sweeper wallet (owner = sweeper wallet, sweepTo = the operator
//    wallet, which is also the withdrawal wallet) unless contracts/deposits/address.json already
//    has one (--redeploy for a new one), and writes contracts/deposits/address.json.
// 4. Checks owner(), sweepTo(), implementation().factory(), that addressOf() equals
//    shared/deposit-address.ts depositAddressFor() for several accounts, and that sweep() is
//    owner-only (eth_call, nothing sent).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPublicClient, createWalletClient, formatEther, getAddress, http, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { depositAddressFor, depositSalt } from '../shared/deposit-address.ts';

const require = createRequire(import.meta.url);
const solc = require(process.env.SOLC_PATH || 'solc');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const source = fs.readFileSync(path.join(root, 'contracts/deposits/StarBoxDeposits.sol'), 'utf8');

const out = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { 'StarBoxDeposits.sol': { content: source } },
      settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
    }),
  ),
);
const problems = out.errors ?? [];
if (problems.some((e) => e.severity === 'error')) {
  console.error(problems.map((e) => e.formattedMessage).join('\n'));
  process.exit(1);
}
for (const w of problems) console.warn(w.formattedMessage);
const factoryArt = out.contracts['StarBoxDeposits.sol'].StarBoxDepositFactory;
const forwarderArt = out.contracts['StarBoxDeposits.sol'].StarBoxDepositForwarder;
const abi = factoryArt.abi;
const bytecode = `0x${factoryArt.evm.bytecode.object}`;
console.log(`compiled StarBoxDepositFactory (${(bytecode.length - 2) / 2} bytes, forwarder ${forwarderArt.evm.bytecode.object.length / 2} bytes)`);
if (process.argv.includes('--compile-only')) process.exit(0);

const CONFIG = path.join(os.homedir(), '.config/gacha-dapp');
const SWEEPER_KEY_FILE = path.join(CONFIG, 'testnet-sweeper.key');
const OPERATOR_KEY_FILE = path.join(CONFIG, 'testnet-operator.key');
const ADDRESS_FILE = path.join(root, 'contracts/deposits/address.json');
/** The withdrawal wallet (= operator wallet on testnet): swept money goes here. */
const SWEEP_TO = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B';

// ---- the sweeper wallet (created once) ----
if (!fs.existsSync(SWEEPER_KEY_FILE)) {
  fs.mkdirSync(CONFIG, { recursive: true, mode: 0o700 });
  fs.writeFileSync(SWEEPER_KEY_FILE, generatePrivateKey() + '\n', { mode: 0o600, flag: 'wx' });
  console.log(`created a new sweeper wallet key in ${SWEEPER_KEY_FILE}`);
}
fs.chmodSync(SWEEPER_KEY_FILE, 0o600);
const sweeper = privateKeyToAccount(fs.readFileSync(SWEEPER_KEY_FILE, 'utf8').trim());
const operator = privateKeyToAccount(fs.readFileSync(OPERATOR_KEY_FILE, 'utf8').trim());
if (sweeper.address === operator.address) throw new Error('the sweeper wallet must not be the operator wallet');
if (operator.address !== SWEEP_TO) throw new Error(`the operator wallet is ${operator.address}, expected ${SWEEP_TO}`);

const transport = http(process.env.BSC_TESTNET_RPC || 'https://bsc-testnet-rpc.publicnode.com');
const pub = createPublicClient({ chain: bscTestnet, transport });
if ((await pub.getChainId()) !== 97) throw new Error('RPC is not BNB Smart Chain testnet (97); refusing to continue');

// ---- gas money for the sweeper wallet ----
let gas = await pub.getBalance({ address: sweeper.address });
console.log(`sweeper wallet ${sweeper.address} · ${formatEther(gas)} tBNB`);
if (gas < parseEther('0.01')) {
  const opGas = await pub.getBalance({ address: operator.address });
  const send = parseEther('0.02') - gas;
  if (opGas < send + parseEther('0.005')) throw new Error(`operator ${operator.address} has only ${formatEther(opGas)} tBNB`);
  const opWallet = createWalletClient({ chain: bscTestnet, transport, account: operator });
  const hash = await opWallet.sendTransaction({ to: sweeper.address, value: send });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`funding failed: ${hash}`);
  gas = await pub.getBalance({ address: sweeper.address });
  console.log(`funded ${formatEther(send)} tBNB from the operator (${hash}); sweeper wallet now ${formatEther(gas)} tBNB`);
}

// ---- the contract ----
const existing = fs.existsSync(ADDRESS_FILE) ? JSON.parse(fs.readFileSync(ADDRESS_FILE, 'utf8')) : null;
let info = existing;
if (!existing?.factory || process.argv.includes('--redeploy')) {
  const wallet = createWalletClient({ chain: bscTestnet, transport, account: sweeper });
  const hash = await wallet.deployContract({ abi, bytecode, args: [SWEEP_TO] });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`deploy failed: ${hash}`);
  const forwarder = await pub.readContract({ address: r.contractAddress, abi, functionName: 'implementation' });
  info = {
    chainId: 97,
    factory: getAddress(r.contractAddress),
    forwarder,
    owner: sweeper.address,
    sweepTo: SWEEP_TO,
    deployTx: hash,
    deployBlock: Number(r.blockNumber),
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(ADDRESS_FILE, JSON.stringify(info, null, 2) + '\n');
  console.log(`StarBoxDepositFactory: ${r.contractAddress} · forwarder ${forwarder} (tx ${hash})`);
} else {
  console.log(`StarBoxDepositFactory already deployed: ${existing.factory} (use --redeploy for a new one)`);
}

// ---- checks (nothing is sent) ----
const read = (functionName, args = []) => pub.readContract({ address: info.factory, abi, functionName, args });
const eq = (a, b) => a.toLowerCase() === b.toLowerCase();
if (!eq(await read('owner'), sweeper.address)) throw new Error('owner() is not the sweeper wallet');
if (!eq(await read('sweepTo'), SWEEP_TO)) throw new Error('sweepTo() is not the withdrawal wallet');
if (!eq(await read('implementation'), info.forwarder)) throw new Error('implementation() differs from address.json');
const fwdFactory = await pub.readContract({ address: info.forwarder, abi: forwarderArt.abi, functionName: 'factory' });
if (!eq(fwdFactory, info.factory)) throw new Error('forwarder.factory() is not the factory');
for (const accountId of ['acct-1', '00000000-0000-0000-0000-000000000000', 'w_0x44ce90098ae2dc3888306ae4f874f7a88895162d', crypto.randomUUID()]) {
  const onChain = await read('addressOf', [depositSalt(accountId)]);
  const offChain = depositAddressFor(info.factory, info.forwarder, accountId);
  if (onChain !== offChain) throw new Error(`addressOf mismatch for ${accountId}: ${onChain} vs ${offChain}`);
}
await pub.simulateContract({ account: sweeper, address: info.factory, abi, functionName: 'sweep', args: [[depositSalt('acct-1')], []] });
const blocked = await pub
  .simulateContract({ account: operator.address, address: info.factory, abi, functionName: 'sweep', args: [[depositSalt('acct-1')], []] })
  .then(() => false, () => true);
if (!blocked) throw new Error('sweep() is not owner-only');
console.log('owner() = sweeper ✓ · sweepTo() = withdrawal wallet ✓ · forwarder.factory() ✓ · addressOf = depositAddressFor (4 accounts) ✓ · sweep() owner-only ✓');
console.log(`\nDEPOSIT_FACTORY = "${info.factory}"\nDEPOSIT_FORWARDER = "${info.forwarder}"\nSWEEPER_ADDRESS = "${sweeper.address}"`);
