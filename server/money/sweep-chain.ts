// What the sweeper (server/money/sweeps.ts) needs from the chain, behind an interface so tests
// can use a fake chain. Separate from ChainClient (chain.ts): it signs with the sweeper wallet
// (the StarBoxDepositFactory owner, secret SWEEP_KEY of the cron worker), never the hot wallet.
import { createPublicClient, encodeFunctionData, erc20Abi, getAddress, http, keccak256, parseAbi, parseEventLogs } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { GAS_PRICE_PCT } from './chain';
import type { MoneySettings } from './config';

/** The parts of contracts/deposits/StarBoxDeposits.sol the server uses. */
export const depositFactoryAbi = parseAbi([
  'function sweep(bytes32[] salts, address[] tokens)',
  'function sweepNative(bytes32[] salts)',
  'function addressOf(bytes32 salt) view returns (address)',
  'function owner() view returns (address)',
  'function sweepTo() view returns (address)',
  'function implementation() view returns (address)',
  'event Swept(bytes32 indexed salt, address indexed depositAddress, address indexed token, address to, uint256 amount)',
]);

/** One Swept event: `amount` of `token` (zero address = BNB) moved from a deposit address to `to`. */
export interface SweptLog {
  salt: Hex;
  depositAddress: `0x${string}`;
  token: `0x${string}`;
  to: `0x${string}`;
  amount: bigint;
}

export interface SweepReceipt {
  status: 'success' | 'reverted';
  blockNumber: number;
  /** Swept events the factory emitted in the transaction. */
  swept: SweptLog[];
}

export interface SweepFee {
  gas: bigint;
  gasPrice: bigint;
}

export interface SweepChain {
  /** The sweeper wallet, or null when no key is configured (the website itself never has one). */
  sweeperAddress(): `0x${string}` | null;
  blockNumber(): Promise<number>;
  tokenBalance(token: `0x${string}`, owner: `0x${string}`): Promise<bigint>;
  nativeBalance(owner: `0x${string}`): Promise<bigint>;
  /** Transactions sent from `address` and mined so far (the next nonce once nothing is pending; TRON: always 0). */
  nonce(address: `0x${string}`): Promise<number>;
  /** This signed transaction from `owner` can never be mined any more (EVM: nonce moved past it; TRON: expired). */
  superseded(owner: `0x${string}`, nonce: number, raw: Hex): Promise<boolean>;
  /** Gas limit (with headroom) and price for factory.sweep(salts, tokens) from the sweeper. Throws if it would revert. */
  estimateSweep(factory: `0x${string}`, salts: Hex[], tokens: `0x${string}`[]): Promise<SweepFee>;
  /** Sign factory.sweep(salts, tokens) from the sweeper. Nothing is sent. */
  signSweep(factory: `0x${string}`, salts: Hex[], tokens: `0x${string}`[], nonce: number, fee: SweepFee): Promise<{ raw: Hex; hash: Hex }>;
  /** null while the transaction is unknown or not mined yet. */
  receipt(txHash: Hex, factory: `0x${string}`): Promise<SweepReceipt | null>;
  /** Send a signed transaction. Sending one the node already has is not an error. */
  broadcast(raw: Hex): Promise<void>;
}

/** Headroom on the gas estimate: deploying a clone and the token transfer can cost a bit more than estimated. */
const GAS_HEADROOM_PCT = 130n;
const GAS_EXTRA = 30_000n;

export function viemSweepChain(s: MoneySettings, sweepKey?: string): SweepChain {
  const client = createPublicClient({ transport: http(s.rpcUrl, { retryCount: 2, timeout: 15_000, fetchOptions: { headers: s.rpcHeaders } }) });
  const account = sweepKey?.trim() ? privateKeyToAccount(sweepKey.trim() as Hex) : null;
  const data = (salts: Hex[], tokens: `0x${string}`[]) => encodeFunctionData({ abi: depositFactoryAbi, functionName: 'sweep', args: [salts, tokens] });

  return {
    sweeperAddress() {
      return account?.address ?? null;
    },
    async blockNumber() {
      return Number(await client.getBlockNumber({ cacheTime: 0 }));
    },
    async tokenBalance(token, owner) {
      return client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
    },
    async nativeBalance(owner) {
      return client.getBalance({ address: owner });
    },
    async nonce(address) {
      return client.getTransactionCount({ address, blockTag: 'latest' });
    },
    async superseded(owner, nonce) {
      return (await client.getTransactionCount({ address: owner, blockTag: 'latest' })) > nonce;
    },
    async estimateSweep(factory, salts, tokens) {
      if (!account) throw new Error('no sweeper key');
      const [estimate, gasPrice] = await Promise.all([
        client.estimateGas({ account: account.address, to: factory, data: data(salts, tokens), value: 0n }),
        client.getGasPrice(),
      ]);
      return { gas: (estimate * GAS_HEADROOM_PCT) / 100n + GAS_EXTRA, gasPrice: (gasPrice * GAS_PRICE_PCT) / 100n };
    },
    async signSweep(factory, salts, tokens, nonce, fee) {
      if (!account) throw new Error('no sweeper key');
      const raw = await account.signTransaction({
        chainId: s.chainId,
        type: 'legacy',
        to: factory,
        data: data(salts, tokens),
        gas: fee.gas,
        gasPrice: fee.gasPrice,
        nonce,
        value: 0n,
      });
      return { raw, hash: keccak256(raw) };
    },
    async receipt(txHash, factory) {
      try {
        const r = await client.getTransactionReceipt({ hash: txHash });
        const own = r.logs.filter((l) => l.address.toLowerCase() === factory.toLowerCase());
        const logs = parseEventLogs({ abi: depositFactoryAbi, eventName: 'Swept', logs: own, strict: true });
        return {
          status: r.status,
          blockNumber: Number(r.blockNumber),
          swept: logs.map((l) => ({
            salt: l.args.salt,
            depositAddress: getAddress(l.args.depositAddress),
            token: getAddress(l.args.token),
            to: getAddress(l.args.to),
            amount: l.args.amount,
          })),
        };
      } catch (e) {
        if (e instanceof Error && /could not be found|not found/i.test(e.message)) return null;
        throw e;
      }
    },
    async broadcast(raw) {
      try {
        await client.request({ method: 'eth_sendRawTransaction', params: [raw] });
      } catch (e) {
        if (e instanceof Error && /already known|already imported|known transaction/i.test(e.message)) return;
        throw e;
      }
    },
  };
}
