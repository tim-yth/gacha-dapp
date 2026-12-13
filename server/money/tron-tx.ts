// TRON transactions for the money code (server/money/tron-chain.ts): a smart-contract call
// (TriggerSmartContract) encoded as the protobuf java-tron hashes and checks, signed with the same
// secp256k1 key as on EVM networks. Only what Voxa Bet sends is encoded: token transfers from the
// withdrawal wallet and factory.sweep() from the sweeper.
// txID = sha256(raw); signature = r ‖ s ‖ (recovery id + 27) over the txID.
// A TRON transaction has no nonce: it is valid until `expiration` and only while its reference block
// is recent, so a signed transaction that wasn't mined by its expiration can never be mined.
import { bytesToHex, concat, hexToBytes, sha256 } from 'viem';
import type { Hex } from 'viem';
import { sign } from 'viem/accounts';

function varint(n: bigint | number): Uint8Array {
  let v = BigInt(n);
  const out: number[] = [];
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
  return new Uint8Array(out);
}

const key = (field: number, wire: 0 | 2) => varint((field << 3) | wire);
const bytesField = (field: number, b: Uint8Array) => concat([key(field, 2), varint(b.length), b]);
const intField = (field: number, n: bigint | number) => concat([key(field, 0), varint(n)]);

/** 20-byte 0x address → TRON's 21-byte form (0x41 ‖ 20 bytes). */
const tronBytes = (address: `0x${string}`) => concat([new Uint8Array([0x41]), hexToBytes(address)]);

export interface TronCall {
  /** Reference block: its number and 32-byte id (eth_getBlockByNumber's hash on TronGrid). */
  refBlockNumber: number;
  refBlockHash: Hex;
  /** ms since 1970. */
  timestamp: number;
  expiration: number;
  /** Most TRX (in sun) the call may burn for energy. */
  feeLimit: bigint;
  owner: `0x${string}`;
  contract: `0x${string}`;
  data: Hex;
}

/** Transaction.raw of a TriggerSmartContract call, fields in ascending order (as java-tron re-serialises them). */
export function encodeTriggerRaw(c: TronCall): Uint8Array {
  const block = hexToBytes(c.refBlockHash);
  if (block.length !== 32) throw new Error('reference block id must be 32 bytes');
  const number = new Uint8Array(8);
  new DataView(number.buffer).setBigUint64(0, BigInt(c.refBlockNumber));
  const trigger = concat([bytesField(1, tronBytes(c.owner)), bytesField(2, tronBytes(c.contract)), bytesField(4, hexToBytes(c.data))]);
  const any = concat([bytesField(1, new TextEncoder().encode('type.googleapis.com/protocol.TriggerSmartContract')), bytesField(2, trigger)]);
  const contract = concat([intField(1, 31), bytesField(2, any)]); // 31 = TriggerSmartContract
  return concat([
    bytesField(1, number.slice(6, 8)),
    bytesField(4, block.slice(8, 16)),
    intField(8, c.expiration),
    bytesField(11, contract),
    intField(14, c.timestamp),
    intField(18, c.feeLimit),
  ]);
}

export function txId(raw: Uint8Array): Hex {
  return sha256(raw);
}

/** Sign and wrap: the Transaction protobuf (hex, for /wallet/broadcasthex) and its id (0x hex). */
export async function signTron(raw: Uint8Array, privateKey: Hex): Promise<{ raw: Hex; hash: Hex }> {
  const hash = txId(raw);
  const sig = await sign({ hash, privateKey });
  const v = sig.yParity !== undefined ? sig.yParity + 27 : Number(sig.v);
  const signature = concat([hexToBytes(sig.r), hexToBytes(sig.s), new Uint8Array([v])]);
  return { raw: bytesToHex(concat([bytesField(1, raw), bytesField(2, signature)])), hash };
}

/** Read a varint at `i`: [value, next index]. */
function readVarint(b: Uint8Array, i: number): [bigint, number] {
  let v = 0n;
  let shift = 0n;
  for (;;) {
    const x = b[i++];
    if (x === undefined) throw new Error('truncated protobuf');
    v |= BigInt(x & 0x7f) << shift;
    if (x < 0x80) return [v, i];
    shift += 7n;
  }
}

/** The fields of one protobuf message: field number → values (varints as bigint, length-delimited as bytes). */
function fields(b: Uint8Array): Map<number, (bigint | Uint8Array)[]> {
  const out = new Map<number, (bigint | Uint8Array)[]>();
  let i = 0;
  while (i < b.length) {
    const [tag, a] = readVarint(b, i);
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    let value: bigint | Uint8Array;
    if (wire === 0) [value, i] = readVarint(b, a);
    else if (wire === 2) {
      const [len, s] = readVarint(b, a);
      value = b.slice(s, s + Number(len));
      i = s + Number(len);
    } else throw new Error(`unexpected protobuf wire type ${wire}`);
    out.set(field, [...(out.get(field) ?? []), value]);
  }
  return out;
}

/** The expiration (ms) of a signed transaction made by signTron. */
export function expirationOf(signed: Hex): number {
  const raw = fields(hexToBytes(signed)).get(1)?.[0];
  if (!(raw instanceof Uint8Array)) throw new Error('not a signed TRON transaction');
  const exp = fields(raw).get(8)?.[0];
  if (typeof exp !== 'bigint') throw new Error('transaction without expiration');
  return Number(exp);
}
