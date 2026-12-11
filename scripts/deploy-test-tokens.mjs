// Deploy the two test stablecoins (contracts/test-tokens/TestStablecoin.sol) to BNB Smart
// Chain TESTNET, mint a float to the operator wallet, and print the MONEY_TOKENS setting.
//
//   mkdir -p /tmp/solc-build && (cd /tmp/solc-build && npm i solc@0.8.28)
//   SOLC_PATH=/tmp/solc-build/node_modules/solc node scripts/deploy-test-tokens.mjs [--compile-only]
//
// The operator key is read from ~/.config/gacha-dapp/testnet-operator.key and never printed.
// It needs a little test BNB (https://www.bnbchain.org/en/testnet-faucet).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPublicClient, createWalletClient, formatEther, http, parseUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const require = createRequire(import.meta.url);
const solc = require(process.env.SOLC_PATH || 'solc');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const source = fs.readFileSync(path.join(root, 'contracts/test-tokens/TestStablecoin.sol'), 'utf8');

const out = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { 'TestStablecoin.sol': { content: source } },
      settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
    }),
  ),
);
const errors = (out.errors ?? []).filter((e) => e.severity === 'error');
if (errors.length) {
  console.error(errors.map((e) => e.formattedMessage).join('\n'));
  process.exit(1);
}
const { abi, evm } = out.contracts['TestStablecoin.sol'].TestStablecoin;
const bytecode = `0x${evm.bytecode.object}`;
console.log(`compiled TestStablecoin (${(bytecode.length - 2) / 2} bytes)`);
if (process.argv.includes('--compile-only')) process.exit(0);

const key = fs.readFileSync(path.join(os.homedir(), '.config/gacha-dapp/testnet-operator.key'), 'utf8').trim();
const account = privateKeyToAccount(key);
const transport = http(process.env.BSC_TESTNET_RPC || 'https://bsc-testnet-rpc.publicnode.com');
const pub = createPublicClient({ chain: bscTestnet, transport });
const wallet = createWalletClient({ chain: bscTestnet, transport, account });

const gas = await pub.getBalance({ address: account.address });
console.log(`operator ${account.address} · ${formatEther(gas)} tBNB`);
if (gas < parseUnits('0.005', 18)) {
  console.error('Not enough test BNB on the operator wallet (need ≥ 0.005). Send some from https://www.bnbchain.org/en/testnet-faucet first.');
  process.exit(1);
}

const FLOAT = parseUnits('100000', 18);
const tokens = [];
for (const [name, symbol] of [['StarBox Test USDT', 'USDT'], ['StarBox Test USDC', 'USDC']]) {
  const hash = await wallet.deployContract({ abi, bytecode, args: [name, symbol] });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success' || !r.contractAddress) throw new Error(`${symbol} deploy failed: ${hash}`);
  const mint = await wallet.writeContract({ address: r.contractAddress, abi, functionName: 'mint', args: [account.address, FLOAT] });
  await pub.waitForTransactionReceipt({ hash: mint });
  console.log(`${symbol}: ${r.contractAddress} (minted ${formatEther(FLOAT)} to the operator)`);
  tokens.push({ symbol, address: r.contractAddress, decimals: 18 });
}
fs.writeFileSync(path.join(root, 'contracts/test-tokens/addresses.json'), JSON.stringify({ chainId: 97, operator: account.address, tokens }, null, 2) + '\n');
console.log(`\nMONEY_TOKENS = '${JSON.stringify(tokens)}'`);
