// What anchoring needs from the chain, behind an interface so tests can use a fake chain
// (same idea as server/money/chain.ts). The real one talks JSON-RPC through viem and signs
// with the dedicated anchor wallet (ANCHOR_KEY, cron worker only).
import { createPublicClient, encodeFunctionData, http, keccak256 } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { AnchoredEvent } from '../../shared/anchor';
import { ANCHOR_ABI, anchoredEvents } from '../../shared/anchor';
import type { AnchorSettings } from './config';

export interface AnchorReceipt {
  status: 'success' | 'reverted';
  blockNumber: number;
  /** Anchored events the anchor contract emitted in this transaction. */
  events: AnchoredEvent[];
}

export interface AnchorChain {
  blockNumber(): Promise<number>;
  /** null while the transaction is unknown or not mined yet. */
  receipt(txHash: Hex): Promise<AnchorReceipt | null>;
  /** The anchor wallet, or null without a key (the website never has one). */
  address(): `0x${string}` | null;
  /** Transactions sent from `address` and mined so far. */
  nonce(address: `0x${string}`): Promise<number>;
  nativeBalance(address: `0x${string}`): Promise<bigint>;
  /** Sign anchor(root, count, firstSeq) from the anchor wallet. Nothing is sent. */
  signAnchor(root: Hex, count: number, firstSeq: number, nonce: number): Promise<{ raw: Hex; hash: Hex }>;
  /** Send a signed transaction. Sending one the node already has is not an error. */
  broadcast(raw: Hex): Promise<void>;
}

/** anchor() costs ~27k gas (one storage read and one event); the limit leaves room. */
const ANCHOR_GAS = 60_000n;

export function viemAnchorChain(s: AnchorSettings, key?: string): AnchorChain {
  const client = createPublicClient({ transport: http(s.rpcUrl, { retryCount: 2, timeout: 15_000 }) });
  const account = key ? privateKeyToAccount(key.trim() as Hex) : null;
  return {
    async blockNumber() {
      return Number(await client.getBlockNumber({ cacheTime: 0 }));
    },
    async receipt(txHash) {
      try {
        const r = await client.getTransactionReceipt({ hash: txHash });
        return { status: r.status, blockNumber: Number(r.blockNumber), events: anchoredEvents(r.logs, s.contract) };
      } catch (e) {
        if (e instanceof Error && /could not be found|not found/i.test(e.message)) return null;
        throw e;
      }
    },
    address() {
      return account?.address ?? null;
    },
    async nonce(address) {
      return client.getTransactionCount({ address, blockTag: 'latest' });
    },
    async nativeBalance(address) {
      return client.getBalance({ address });
    },
    async signAnchor(root, count, firstSeq, nonce) {
      if (!account) throw new Error('no anchor wallet key');
      const gasPrice = await client.getGasPrice();
      const raw = await account.signTransaction({
        chainId: s.chainId,
        type: 'legacy',
        to: s.contract,
        data: encodeFunctionData({ abi: ANCHOR_ABI, functionName: 'anchor', args: [root, count, BigInt(firstSeq)] }),
        gas: ANCHOR_GAS,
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
