// The money code's chain access on TRON (MONEY_CHAINS family 'tron'). Reads — blocks, receipts,
// Transfer and Swept logs, balances, contract calls — go through TronGrid's Ethereum-style JSON-RPC
// (settings rpcUrl, …/jsonrpc), so they are the EVM clients' (chain.ts, sweep-chain.ts). Sending is
// TRON's own: a TriggerSmartContract transaction signed here (tron-tx.ts) and broadcast through the
// HTTP API next to the JSON-RPC. There are no nonces: a transaction is valid until its expiration,
// which `superseded` uses to know one can never be mined any more.
import { encodeFunctionData, erc20Abi } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { ChainClient } from './chain';
import { viemChain } from './chain';
import type { MoneySettings } from './config';
import type { SweepChain } from './sweep-chain';
import { depositFactoryAbi, viemSweepChain } from './sweep-chain';
import { encodeTriggerRaw, expirationOf, signTron } from './tron-tx';

/** A transaction stays valid this long after its reference block. */
const EXPIRY_MS = 6 * 60_000;
/** The reference block is this many blocks behind the head (TRON confirms a block after ~19). */
const REF_BEHIND = 20;
/** A token transfer may burn at most this much TRX (in sun) for energy. */
const TRANSFER_FEE_LIMIT = 100_000_000n;
/** Expired transactions are written off only this long after their expiration: TronGrid answers from
 *  several nodes, and one a little behind must not make a transaction mined near its expiry look lost. */
const EXPIRY_MARGIN_MS = 10 * 60_000;
/** Nothing is signed while the node's newest block is older than this (a node that is stuck). */
const MAX_HEAD_AGE_MS = 60_000;
/** Every call to TronGrid gives up after this long. */
const TIMEOUT_MS = 15_000;
/** TRX (in sun) for bandwidth on top of the energy a sweep burns. */
const BANDWIDTH_SUN = 2_000_000n;

type Rpc = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };

function jsonRpc(url: string, headers: Record<string, string>): Rpc {
  let id = 0;
  return {
    async request({ method, params = [] }) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`TRON JSON-RPC ${method}: HTTP ${res.status}`);
      const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
      if (body.error) throw new Error(`TRON JSON-RPC ${method}: ${body.error.message ?? 'error'}`);
      return body.result;
    },
  };
}

/** TronGrid's HTTP API lives next to its JSON-RPC (https://nile.trongrid.io/jsonrpc → https://nile.trongrid.io). */
function apiBase(rpcUrl: string): string {
  return rpcUrl.replace(/\/jsonrpc\/?$/, '').replace(/\/+$/, '');
}

interface Block {
  number: number;
  hash: Hex;
  /** ms */
  timestamp: number;
}

async function block(rpc: Rpc, tag: number | 'latest'): Promise<Block> {
  const b = (await rpc.request({ method: 'eth_getBlockByNumber', params: [tag === 'latest' ? tag : `0x${tag.toString(16)}`, false] })) as {
    number: string; hash: Hex; timestamp: string;
  } | null;
  if (!b) throw new Error(`TRON block ${tag} not found`);
  return { number: Number(b.number), hash: b.hash, timestamp: Number(b.timestamp) * 1000 };
}

/** Sign a contract call from `key`'s account, referencing a block a little behind the head. The
 *  timestamp is the wall clock in ms, so two otherwise identical calls never share a transaction id
 *  (a node would take the second as a duplicate of the first). */
async function signCall(rpc: Rpc, key: Hex, contract: `0x${string}`, data: Hex, feeLimit: bigint, now = Date.now()): Promise<{ raw: Hex; hash: Hex }> {
  const head = await block(rpc, 'latest');
  if (now - head.timestamp > MAX_HEAD_AGE_MS) throw new Error(`TRON node is behind (newest block ${Math.round((now - head.timestamp) / 1000)} s old)`);
  const ref = await block(rpc, Math.max(0, head.number - REF_BEHIND));
  const raw = encodeTriggerRaw({
    refBlockNumber: ref.number,
    refBlockHash: ref.hash,
    timestamp: now,
    expiration: ref.timestamp + EXPIRY_MS,
    feeLimit,
    owner: privateKeyToAccount(key).address,
    contract,
    data,
  });
  return signTron(raw, key);
}

async function broadcast(rpcUrl: string, headers: Record<string, string>, raw: Hex): Promise<void> {
  const res = await fetch(`${apiBase(rpcUrl)}/wallet/broadcasthex`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ transaction: raw.slice(2) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`TRON broadcast: HTTP ${res.status}`);
  const r = (await res.json()) as { result?: boolean; code?: string; message?: string };
  // Sending one the node already has is not an error.
  if (r.result || r.code === 'DUP_TRANSACTION_ERROR') return;
  let message = r.message ?? '';
  if (/^[0-9a-f]+$/i.test(message) && message.length % 2 === 0) message = new TextDecoder().decode(Uint8Array.from(message.match(/../g)!.map((x) => parseInt(x, 16))));
  throw new Error(`TRON broadcast: ${r.code ?? 'failed'} ${message}`.trim());
}

/** Past its expiration (by the chain's own clock, with a margin): it can never be mined. */
async function expired(rpc: Rpc, raw: Hex): Promise<boolean> {
  return (await block(rpc, 'latest')).timestamp > expirationOf(raw) + EXPIRY_MARGIN_MS;
}

function normalKey(key: string): Hex {
  const k = key.trim();
  return (k.startsWith('0x') ? k : `0x${k}`) as Hex;
}

export function tronChain(s: MoneySettings, hotKey?: string): ChainClient {
  const reads = viemChain(s, hotKey);
  const rpc = jsonRpc(s.rpcUrl, s.rpcHeaders);
  const key = hotKey?.trim() ? normalKey(hotKey) : null;
  const hot = key ? privateKeyToAccount(key).address : null;
  return {
    ...reads,
    hotAddress: () => hot,
    async nonce() {
      return 0;
    },
    async superseded(_owner, _nonce, raw) {
      return expired(rpc, raw);
    },
    async signTransfer(token, to, value) {
      if (!key) throw new Error('no hot wallet key');
      return signCall(rpc, key, token, encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, value] }), TRANSFER_FEE_LIMIT);
    },
    broadcast: (raw) => broadcast(s.rpcUrl, s.rpcHeaders, raw),
  };
}

export function tronSweepChain(s: MoneySettings, sweepKey?: string): SweepChain {
  // The EVM client estimates through eth_estimateGas (energy on TRON) from the sweeper; its signing is replaced below.
  const reads = viemSweepChain(s, sweepKey);
  const rpc = jsonRpc(s.rpcUrl, s.rpcHeaders);
  const key = sweepKey?.trim() ? normalKey(sweepKey) : null;
  const sweeper = key ? privateKeyToAccount(key).address : null;
  const data = (salts: Hex[], tokens: `0x${string}`[]) => encodeFunctionData({ abi: depositFactoryAbi, functionName: 'sweep', args: [salts, tokens] });
  return {
    ...reads,
    sweeperAddress: () => sweeper,
    async nonce() {
      return 0;
    },
    async superseded(_owner, _nonce, raw) {
      return expired(rpc, raw);
    },
    async estimateSweep(factory, salts, tokens) {
      if (!sweeper) throw new Error('no sweeper key');
      // Energy (with the same headroom as on EVM) × sun per energy, plus the bandwidth as energy's worth,
      // so the sweeper's balance check (gas × gasPrice) covers both.
      const fee = await reads.estimateSweep(factory, salts, tokens);
      return { gas: fee.gas + (BANDWIDTH_SUN + fee.gasPrice - 1n) / fee.gasPrice, gasPrice: fee.gasPrice };
    },
    async signSweep(factory, salts, tokens, _nonce, fee) {
      if (!key) throw new Error('no sweeper key');
      return signCall(rpc, key, factory, data(salts, tokens), fee.gas * fee.gasPrice);
    },
    broadcast: (raw) => broadcast(s.rpcUrl, s.rpcHeaders, raw),
  };
}
