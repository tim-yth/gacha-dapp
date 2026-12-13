// TRON addresses and per-account deposit addresses. TRON uses the same 20-byte account ids as
// Ethereum (the same secp256k1 key gives the same 20 bytes), shown as base58check of 0x41 ‖ 20 bytes
// ("T…"). The money code keeps the 20 bytes as 0x hex everywhere (the TronGrid JSON-RPC speaks that
// too) and turns them into "T…" only where people see or type them.
// The TVM's CREATE2 prefixes 0x41 where the EVM prefixes 0xff, so deposit addresses differ from the
// EVM ones (contracts/deposits/StarBoxDepositsTron.sol computes them the same way).
import { bytesToHex, concat, getAddress, hexToBytes, keccak256, sha256 } from 'viem';
import type { Hex } from 'viem';
import { cloneInitCode, depositSalt } from './deposit-address';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = '1' + out;
  }
  return out;
}

function unbase58(s: string): Uint8Array | null {
  let n = 0n;
  for (const ch of s) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const ch of s) {
    if (ch !== '1') break;
    bytes.unshift(0);
  }
  return new Uint8Array(bytes);
}

const checksum = (payload: Uint8Array) => hexToBytes(sha256(hexToBytes(sha256(payload)))).slice(0, 4);

/** 0x hex (20 bytes) → "T…". */
export function toTron(address: string): string {
  const payload = concat([new Uint8Array([0x41]), hexToBytes(getAddress(address))]);
  return base58(concat([payload, checksum(payload)]));
}

/** "T…" → checksummed 0x hex, or null when it isn't a valid TRON address. */
export function fromTron(address: string): `0x${string}` | null {
  const raw = unbase58(address.trim());
  if (!raw || raw.length !== 25 || raw[0] !== 0x41) return null;
  const payload = raw.slice(0, 21);
  const sum = checksum(payload);
  if (sum.some((b, i) => b !== raw[21 + i])) return null;
  return getAddress(bytesToHex(payload.slice(1)));
}

export function isTronAddress(address: unknown): address is string {
  return typeof address === 'string' && /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address.trim()) && fromTron(address) !== null;
}

/** The account's deposit address on TRON for this factory and forwarder implementation (0x hex). */
export function tronDepositAddressFor(factory: `0x${string}`, implementation: `0x${string}`, accountId: string): `0x${string}` {
  const hash = keccak256(concat(['0x41', getAddress(factory), depositSalt(accountId), keccak256(cloneInitCode(implementation))]) as Hex);
  return getAddress(`0x${hash.slice(26)}`);
}
