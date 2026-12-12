// Small helpers: ids, money, hashing, display names.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';

/** 9 base36 chars of epoch ms: string order = time order. */
export function timePrefix(now: number): string {
  return Math.max(0, Math.floor(now)).toString(36).padStart(9, '0');
}

let lastMs = -1;
let seq = 0;

/** Time-sortable unique id (17 chars): time, a per-isolate counter within the same ms, random. */
export function newId(now: number): string {
  const ms = Math.max(0, Math.floor(now));
  if (ms === lastMs) seq++;
  else {
    lastMs = ms;
    seq = 0;
  }
  let s = timePrefix(ms) + (seq % 46_656).toString(36).padStart(3, '0');
  for (const b of randomBytes(5)) s += B36[b % 36];
  return s;
}

export function randomInt(n: number): number {
  const b = randomBytes(4);
  return (((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0) % n;
}

/** Cookie token (hex, 32 random bytes). */
export function randomToken(): string {
  return bytesToHex(randomBytes(32));
}

export function sha256Hex(s: string): string {
  return bytesToHex(sha256(utf8ToBytes(s)));
}

/** Cents → USDT number with 2 decimals. */
export function usdt(cents: number): number {
  return Math.round(cents) / 100;
}

/** Stake in cents for `units` × base bet (stake units are whole numbers; payouts use payoutCents in shared/engine.ts). */
export function centsTimes(baseCents: number, units: number): number {
  return Math.round(baseCents * units + 1e-7);
}

export function guestName(): string {
  return `訪客 ${1000 + randomInt(9000)}`;
}

/** Public name of a Google account: anonymous, never the Google name or email. */
export function playerName(): string {
  return `玩家 ${1000 + randomInt(9000)}`;
}

/** "0x7a3f…9c2E" from a checksummed address. */
export function walletName(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function parseJson<T = unknown>(s: string | null | undefined, fallback: T): T {
  if (s == null) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
