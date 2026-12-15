// A fake EVM network for the money tests: player transfers, Transfer logs, token and native
// balances, and a hot wallet whose signed transfers are mined (or not) on broadcast.
import { concat, getAddress, getContractAddress, keccak256, toHex } from 'viem';
import type { Hex } from 'viem';
import type { ChainClient, TransferLog, TxReceipt } from '../server/money/chain';
import { cloneInitCode } from '../shared/deposit-address';

export const HOT = '0x3333333333333333333333333333333333333333' as const;
/** The deposit forwarder every fake factory uses unless `forwarders` says otherwise (the tests' DEPOSIT_FORWARDER). */
export const FORWARDER = '0x7777777777777777777777777777777777777777' as const;

interface SignedTx { token: `0x${string}`; to: `0x${string}`; value: bigint; nonce: number; hash: Hex }

export class FakeChain implements ChainClient {
  head = 1_000;
  /** Each blockNumber() call moves the chain on by one block (time passes). */
  autoAdvance = false;
  receipts = new Map<string, TxReceipt>();
  logs: TransferLog[] = [];
  balances = new Map<string, bigint>();
  native = new Map<string, bigint>();
  minedNonce = 0;
  signed = new Map<string, SignedTx>();
  broadcasts: Hex[] = [];
  /** Throw on the next n broadcasts (node down). */
  failBroadcasts = 0;
  /** Mine broadcasts right away; false = they sit in the mempool. */
  mine = true;
  /** Make the next mined withdrawal revert. */
  revertNext = false;
  /** Mine the next withdrawal as a success that moves nothing (a token answering false without reverting). */
  silentNext = false;
  hot: `0x${string}` | null;
  private seq = 0;
  /** Each fake network numbers its transactions apart, so two networks never share a hash. */
  private tag: string;

  /** The chain id the node reports. */
  id: number;
  /** decimals() per token (lowercase address); 18 when not set. */
  decimals = new Map<string, number>();
  /** Forwarder implementation per factory (lowercase address); FORWARDER when not set. */
  forwarders = new Map<string, `0x${string}`>();

  constructor(hot: `0x${string}` | null = HOT, tag = '', id = 97) {
    this.hot = hot;
    this.tag = tag;
    this.id = id;
  }

  async chainId() {
    return this.id;
  }
  async tokenDecimals(token: `0x${string}`) {
    return this.decimals.get(token.toLowerCase()) ?? 18;
  }
  /** CREATE2 prefix of this chain's factories: 0xff on EVM networks, 0x41 on TRON. */
  create2Prefix: '0xff' | '0x41' = '0xff';
  async factoryAddressOf(factory: `0x${string}`, salt: Hex) {
    const forwarder = this.forwarders.get(factory.toLowerCase()) ?? FORWARDER;
    if (this.create2Prefix === '0xff') return getContractAddress({ opcode: 'CREATE2', from: factory, salt, bytecode: cloneInitCode(forwarder) });
    return getAddress(`0x${keccak256(concat(['0x41', factory, salt, keccak256(cloneInitCode(forwarder))])).slice(26)}`);
  }

  key(token: string, owner: string) {
    return `${token.toLowerCase()}:${owner.toLowerCase()}`;
  }
  give(token: `0x${string}`, owner: `0x${string}`, value: bigint) {
    this.balances.set(this.key(token, owner), (this.balances.get(this.key(token, owner)) ?? 0n) + value);
  }
  advance(n: number) {
    this.head += n;
  }
  /** A player's transfer, mined in the next block. */
  transfer(token: `0x${string}`, from: `0x${string}`, to: `0x${string}`, value: bigint, status: 'success' | 'reverted' = 'success'): Hex {
    const txHash = keccak256(toHex(`tx-${this.tag}${++this.seq}`));
    const blockNumber = ++this.head;
    const log: TransferLog = { token, from, to, value, txHash, logIndex: 0, blockNumber };
    this.receipts.set(txHash, { status, blockNumber, transfers: status === 'success' ? [log] : [] });
    if (status === 'success') this.logs.push(log);
    return txHash;
  }

  async blockNumber() {
    if (this.autoAdvance) this.head++;
    return this.head;
  }
  async receipt(h: Hex) {
    return this.receipts.get(h) ?? null;
  }
  /** Calls to transfersToAny (how many addresses each) and the token lists they asked for. */
  anyCalls: number[] = [];
  anyTokens: string[][] = [];
  async transfersToAny(tokens: `0x${string}`[], to: `0x${string}`[], fromBlock: number, toBlock: number) {
    this.anyCalls.push(to.length);
    this.anyTokens.push(tokens.map((t) => t.toLowerCase()));
    const want = new Set(to.map((a) => a.toLowerCase()));
    const of = new Set(tokens.map((t) => t.toLowerCase()));
    return this.logs.filter((l) => of.has(l.token.toLowerCase()) && want.has(l.to.toLowerCase()) && l.blockNumber >= fromBlock && l.blockNumber <= toBlock);
  }
  async tokenBalance(token: `0x${string}`, owner: `0x${string}`) {
    return this.balances.get(this.key(token, owner)) ?? 0n;
  }
  async nativeBalance(owner: `0x${string}`) {
    return this.native.get(owner.toLowerCase()) ?? 10n ** 17n;
  }
  hotAddress() {
    return this.hot;
  }
  async nonce() {
    return this.minedNonce;
  }
  async superseded(_owner: `0x${string}`, nonce: number) {
    return this.minedNonce > nonce;
  }
  async signTransfer(token: `0x${string}`, to: `0x${string}`, value: bigint, nonce: number) {
    const hash = keccak256(toHex(`w-${this.tag}${token}-${to}-${value}-${nonce}`));
    const raw = toHex(`raw:${hash}`) as Hex;
    this.signed.set(raw, { token, to, value, nonce, hash });
    return { raw, hash };
  }
  async broadcast(raw: Hex) {
    if (this.failBroadcasts > 0) {
      this.failBroadcasts--;
      throw new Error('node unavailable');
    }
    this.broadcasts.push(raw);
    if (this.mine) this.mineTx(raw);
  }
  mineTx(raw: Hex) {
    const tx = this.signed.get(raw)!;
    if (this.receipts.has(tx.hash) || tx.nonce !== this.minedNonce) return; // already mined / nonce gone
    this.minedNonce++;
    const blockNumber = ++this.head;
    if (this.revertNext) {
      this.revertNext = false;
      this.receipts.set(tx.hash, { status: 'reverted', blockNumber, transfers: [] });
      return;
    }
    if (this.silentNext) {
      this.silentNext = false;
      this.receipts.set(tx.hash, { status: 'success', blockNumber, transfers: [] });
      return;
    }
    const from = this.hot!;
    if ((this.balances.get(this.key(tx.token, from)) ?? 0n) < tx.value) throw new Error('fake chain: hot wallet overdrawn');
    this.give(tx.token, from, -tx.value);
    this.give(tx.token, tx.to, tx.value);
    const log: TransferLog = { token: tx.token, from, to: tx.to, value: tx.value, txHash: tx.hash, logIndex: 0, blockNumber };
    this.receipts.set(tx.hash, { status: 'success', blockNumber, transfers: [log] });
    this.logs.push(log);
  }
  /** Tokens that left the hot wallet. */
  paidTo(owner: string) {
    return this.logs.filter((l) => l.from === this.hot && l.to.toLowerCase() === owner.toLowerCase()).reduce((s, l) => s + l.value, 0n);
  }
}
