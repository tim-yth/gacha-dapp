// Deploy StarBoxAnchor (contracts/anchor/StarBoxAnchor.sol) to BNB Smart Chain TESTNET from a
// dedicated anchor wallet, so its nonces never collide with withdrawals from the hot wallet.
//
//   mkdir -p /tmp/solc-build && (cd /tmp/solc-build && npm i solc@0.8.28)
//   SOLC_PATH=/tmp/solc-build/node_modules/solc node scripts/deploy-anchor.mjs [--compile-only] [--redeploy]
//
// 1. Creates the anchor wallet key in ~/.config/gacha-dapp/testnet-anchor.key (mode 600) if it
//    doesn't exist yet. Keys are never printed.
// 2. Tops the anchor wallet up to 0.02 test BNB from the testnet operator wallet
//    (~/.config/gacha-dapp/testnet-operator.key) when it holds less than 0.01.
// 3. Deploys the contract from the anchor wallet (skipped when contracts/anchor/address.json
//    already has one, unless --redeploy) and writes contracts/anchor/address.json.
// 4. Checks owner() and that anchor() would succeed from the anchor wallet (eth_call, nothing sent).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPublicClient, createWalletClient, formatEther, http, parseEther, zeroHash } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const require = createRequire(import.meta.url);
const solc = require(process.env.SOLC_PATH || 'solc');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const source = fs.readFileSync(path.join(root, 'contracts/anchor/StarBoxAnchor.sol'), 'utf8');

const out = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { 'StarBoxAnchor.sol': { content: source } },
      settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
    }),
  ),
);
const errors = (out.errors ?? []).filter((e) => e.severity === 'error');
if (errors.length) {
  console.error(errors.map((e) => e.formattedMessage).join('\n'));
  process.exit(1);
}
const { abi, evm } = out.contracts['StarBoxAnchor.sol'].StarBoxAnchor;
const bytecode = `0x${evm.bytecode.object}`;
console.log(`compiled StarBoxAnchor (${(bytecode.length - 2) / 2} bytes)`);
if (process.argv.includes('--compile-only')) process.exit(0);

const CONFIG = path.join(os.homedir(), '.config/gacha-dapp');
const ANCHOR_KEY_FILE = path.join(CONFIG, 'testnet-anchor.key');
const OPERATOR_KEY_FILE = path.join(CONFIG, 'testnet-operator.key');
const ADDRESS_FILE = path.join(root, 'contracts/anchor/address.json');

// ---- the anchor wallet (created once) ----
if (!fs.existsSync(ANCHOR_KEY_FILE)) {
  fs.mkdirSync(CONFIG, { recursive: true, mode: 0o700 });
  fs.writeFileSync(ANCHOR_KEY_FILE, generatePrivateKey() + '\n', { mode: 0o600, flag: 'wx' });
  console.log(`created a new anchor wallet key in ${ANCHOR_KEY_FILE}`);
}
fs.chmodSync(ANCHOR_KEY_FILE, 0o600);
const anchorAccount = privateKeyToAccount(fs.readFileSync(ANCHOR_KEY_FILE, 'utf8').trim());
const operator = privateKeyToAccount(fs.readFileSync(OPERATOR_KEY_FILE, 'utf8').trim());
if (anchorAccount.address === operator.address) throw new Error('the anchor wallet must not be the operator wallet');

const transport = http(process.env.BSC_TESTNET_RPC || 'https://bsc-testnet-rpc.publicnode.com');
const pub = createPublicClient({ chain: bscTestnet, transport });
if ((await pub.getChainId()) !== 97) throw new Error('RPC is not BNB Smart Chain testnet (97); refusing to continue');

// ---- gas money for the anchor wallet ----
let gas = await pub.getBalance({ address: anchorAccount.address });
console.log(`anchor wallet ${anchorAccount.address} · ${formatEther(gas)} tBNB`);
if (gas < parseEther('0.01')) {
  const opGas = await pub.getBalance({ address: operator.address });
  const send = parseEther('0.02') - gas;
  if (opGas < send + parseEther('0.005')) throw new Error(`operator ${operator.address} has only ${formatEther(opGas)} tBNB`);
  const opWallet = createWalletClient({ chain: bscTestnet, transport, account: operator });
  const hash = await opWallet.sendTransaction({ to: anchorAccount.address, value: send });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`funding failed: ${hash}`);
  gas = await pub.getBalance({ address: anchorAccount.address });
  console.log(`funded ${formatEther(send)} tBNB from the operator (${hash}); anchor wallet now ${formatEther(gas)} tBNB`);
}

// ---- the contract ----
const existing = fs.existsSync(ADDRESS_FILE) ? JSON.parse(fs.readFileSync(ADDRESS_FILE, 'utf8')) : null;
let info = existing;
if (!existing?.contract || process.argv.includes('--redeploy')) {
  const wallet = createWalletClient({ chain: bscTestnet, transport, account: anchorAccount });
  const hash = await wallet.deployContract({ abi, bytecode, args: [] });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`deploy failed: ${hash}`);
  info = {
    chainId: 97,
    contract: r.contractAddress,
    owner: anchorAccount.address,
    deployTx: hash,
    deployBlock: Number(r.blockNumber),
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(ADDRESS_FILE, JSON.stringify(info, null, 2) + '\n');
  console.log(`StarBoxAnchor: ${r.contractAddress} (tx ${hash})`);
} else {
  console.log(`StarBoxAnchor already deployed: ${existing.contract} (use --redeploy for a new one)`);
}

// ---- checks (nothing is sent) ----
const owner = await pub.readContract({ address: info.contract, abi, functionName: 'owner' });
if (owner.toLowerCase() !== anchorAccount.address.toLowerCase()) throw new Error(`owner() is ${owner}, expected the anchor wallet`);
await pub.simulateContract({ account: anchorAccount, address: info.contract, abi, functionName: 'anchor', args: [zeroHash, 1, 0n] });
const blocked = await pub
  .simulateContract({ account: operator.address, address: info.contract, abi, functionName: 'anchor', args: [zeroHash, 1, 0n] })
  .then(() => false, () => true);
if (!blocked) throw new Error('anchor() is not owner-only');
console.log(`owner() = anchor wallet ✓ · anchor() works for it and is refused for others ✓`);
console.log(`\nANCHOR_CONTRACT = "${info.contract}"\nANCHOR_ADDRESS = "${anchorAccount.address}"`);
