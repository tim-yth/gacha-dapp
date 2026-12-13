// What the money code needs from the chain, behind an interface so tests can use a
// fake chain. The real one talks JSON-RPC through viem.
import { createPublicClient, encodeFunctionData, erc20Abi, getAddress, http, keccak256, parseAbi, parseEventLogs } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { MoneySettings } from './config';

export interface TransferLog {
  /** Token contract (checksummed). */
  token: `0x${string}`;
  from: `0x${string}`;
  to: `0x${string}`;
  value: bigint;
  txHash: Hex;
  logIndex: number;
  blockNumber: number;
}

export interface TxReceipt {
  status: 'success' | 'reverted';
  blockNumber: number;
  /** Every ERC-20 Transfer log in the transaction. */
  transfers: TransferLog[];
}

export interface ChainClient {
  /** The chain id the node reports (server/money/verify.ts). */
  chainId(): Promise<number>;
  /** decimals() of a token contract. */
  tokenDecimals(token: `0x${string}`): Promise<number>;
  /** StarBoxDepositFactory.addressOf(salt): the deposit address the factory would deploy. */
  factoryAddressOf(factory: `0x${string}`, salt: Hex): Promise<`0x${string}`>;
  blockNumber(): Promise<number>;
  /** null while the transaction is unknown or not mined yet. */
  receipt(txHash: Hex): Promise<TxReceipt | null>;
  /** Transfer logs of `token` to `to` in blocks [fromBlock, toBlock]. */
  transfersTo(token: `0x${string}`, to: `0x${string}`, fromBlock: number, toBlock: number): Promise<TransferLog[]>;
  /** Transfer logs of `token` to any of `to` (per-account deposit addresses; callers keep `to` to a few hundred). */
  transfersToAny(token: `0x${string}`, to: `0x${string}`[], fromBlock: number, toBlock: number): Promise<TransferLog[]>;
  tokenBalance(token: `0x${string}`, owner: `0x${string}`): Promise<bigint>;
  nativeBalance(owner: `0x${string}`): Promise<bigint>;
  /** The withdrawal (hot) wallet, or null when no key is configured (the website itself never has one). */
  hotAddress(): `0x${string}` | null;
  /** Transactions sent from `address` and mined so far (the next nonce once nothing is pending; TRON: always 0). */
  nonce(address: `0x${string}`): Promise<number>;
  /** This signed transaction from `owner` can never be mined any more (EVM: the owner's nonce moved past
   *  it; TRON: it expired). The caller also checks there is no receipt. */
  superseded(owner: `0x${string}`, nonce: number, raw: Hex): Promise<boolean>;
  /** Sign a token transfer from the hot wallet. Nothing is sent. */
  signTransfer(token: `0x${string}`, to: `0x${string}`, value: bigint, nonce: number): Promise<{ raw: Hex; hash: Hex }>;
  /** Send a signed transaction. Sending one the node already has is not an error. */
  broadcast(raw: Hex): Promise<void>;
}

const addressOfAbi = parseAbi(['function addressOf(bytes32 salt) view returns (address)']);

/** Gas for a token transfer: the node's estimate with 30% + 10k headroom, at least 100k and at most 3M.
 *  Networks price storage differently (a transfer is ~52k on BSC and Base, ~142k on Sepolia since its
 *  gas repricing; Arbitrum counts the L1 data cost in its gas too), so a fixed limit runs out of gas somewhere. */
const TRANSFER_GAS_MIN = 100_000n;
/** Legacy transactions pay gasPrice outright; some networks (Arbitrum) quote exactly the current base fee,
 *  so a tick up drops the transaction. 20% more keeps it in. */
export const GAS_PRICE_PCT = 120n;
const TRANSFER_GAS_MAX = 3_000_000n;

export function viemChain(s: MoneySettings, hotKey?: string): ChainClient {
  const client = createPublicClient({ transport: http(s.rpcUrl, { retryCount: 2, timeout: 15_000, fetchOptions: { headers: s.rpcHeaders } }) });
  const account = hotKey ? privateKeyToAccount(hotKey.trim() as Hex) : null;
  const chain = {
    id: s.chainId,
    name: s.chainName,
    nativeCurrency: { name: s.nativeSymbol, symbol: s.nativeSymbol, decimals: 18 },
    rpcUrls: { default: { http: [s.rpcUrl] } },
  } as const;

  const toTransfer = (l: { address: string; args: { from: string; to: string; value: bigint }; transactionHash: Hex | null; logIndex: number | null; blockNumber: bigint | null }): TransferLog => ({
    token: getAddress(l.address),
    from: getAddress(l.args.from),
    to: getAddress(l.args.to),
    value: l.args.value,
    txHash: l.transactionHash as Hex,
    logIndex: Number(l.logIndex),
    blockNumber: Number(l.blockNumber),
  });

  return {
    async chainId() {
      return client.getChainId();
    },
    async tokenDecimals(token) {
      return Number(await client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }));
    },
    async factoryAddressOf(factory, salt) {
      return getAddress(await client.readContract({ address: factory, abi: addressOfAbi, functionName: 'addressOf', args: [salt] }));
    },
    async blockNumber() {
      return Number(await client.getBlockNumber({ cacheTime: 0 }));
    },
    async receipt(txHash) {
      try {
        const r = await client.getTransactionReceipt({ hash: txHash });
        const logs = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: r.logs, strict: true });
        return { status: r.status, blockNumber: Number(r.blockNumber), transfers: logs.map(toTransfer) };
      } catch (e) {
        if (e instanceof Error && /could not be found|not found/i.test(e.message)) return null;
        throw e;
      }
    },
    async transfersTo(token, to, fromBlock, toBlock) {
      const logs = await client.getContractEvents({
        address: token,
        abi: erc20Abi,
        eventName: 'Transfer',
        args: { to },
        fromBlock: BigInt(fromBlock),
        toBlock: BigInt(toBlock),
        strict: true,
      });
      return logs.map(toTransfer);
    },
    async transfersToAny(token, to, fromBlock, toBlock) {
      if (to.length === 0) return [];
      const logs = await client.getContractEvents({
        address: token,
        abi: erc20Abi,
        eventName: 'Transfer',
        args: { to },
        fromBlock: BigInt(fromBlock),
        toBlock: BigInt(toBlock),
        strict: true,
      });
      return logs.map(toTransfer);
    },
    async tokenBalance(token, owner) {
      return client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
    },
    async nativeBalance(owner) {
      return client.getBalance({ address: owner });
    },
    hotAddress() {
      return account?.address ?? null;
    },
    async nonce(address) {
      return client.getTransactionCount({ address, blockTag: 'latest' });
    },
    async superseded(owner, nonce) {
      return (await client.getTransactionCount({ address: owner, blockTag: 'latest' })) > nonce;
    },
    async signTransfer(token, to, value, nonce) {
      if (!account) throw new Error('no hot wallet key');
      const data = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, value] });
      const [quoted, estimate] = await Promise.all([client.getGasPrice(), client.estimateGas({ account: account.address, to: token, data, value: 0n })]);
      const gasPrice = (quoted * GAS_PRICE_PCT) / 100n;
      const gas = [(estimate * 13n) / 10n + 10_000n, TRANSFER_GAS_MIN].reduce((a, b) => (a > b ? a : b));
      if (gas > TRANSFER_GAS_MAX) throw new Error(`token transfer would need ${gas} gas`);
      const raw = await account.signTransaction({
        chainId: chain.id,
        type: 'legacy',
        to: token,
        data,
        gas,
        gasPrice,
        nonce,
        value: 0n,
      });
      return { raw, hash: keccak256(raw) };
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
