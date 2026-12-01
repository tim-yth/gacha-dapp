// Provably fair randomness, shared by the server (to play rounds) and the
// browser (to let players re-check finished rounds).
//
// Every round is fixed by (serverSeed, clientSeed, nonce) before the bet is
// placed. The player sees sha256(serverSeed) up front; the server reveals
// serverSeed when the player rotates seeds, so anyone can recompute every
// float a round consumed. Same scheme as Stake: block r of floats comes from
// HMAC_SHA256(key = serverSeed, msg = `${clientSeed}:${nonce}:${r}`), and each
// 4 bytes of a block make one float in [0, 1).
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export interface Rng {
  /** Next float in [0, 1). */
  next(): number;
  /** Next integer in [0, n). */
  int(n: number): number;
  /** Floats consumed so far. Persist it between steps of a multi-step round. */
  readonly cursor: number;
}

export interface SeedTriple {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
}

const FLOATS_PER_BLOCK = 8;

/** Deterministic float stream for one round. `startCursor` resumes a stream mid-round. */
export function createRng(serverSeed: string, clientSeed: string, nonce: number, startCursor = 0): Rng {
  const key = utf8ToBytes(serverSeed);
  let cursor = startCursor;
  let blockIndex = -1;
  let block = new Uint8Array(32);

  function floatAt(i: number): number {
    const r = Math.floor(i / FLOATS_PER_BLOCK);
    if (r !== blockIndex) {
      block = hmac(sha256, key, utf8ToBytes(`${clientSeed}:${nonce}:${r}`));
      blockIndex = r;
    }
    const o = (i % FLOATS_PER_BLOCK) * 4;
    return block[o] / 256 + block[o + 1] / 65536 + block[o + 2] / 16777216 + block[o + 3] / 4294967296;
  }

  return {
    next: () => floatAt(cursor++),
    int: (n: number) => Math.floor(floatAt(cursor++) * n),
    get cursor() {
      return cursor;
    },
  };
}

export function rngFromSeeds(seeds: SeedTriple, startCursor = 0): Rng {
  return createRng(seeds.serverSeed, seeds.clientSeed, seeds.nonce, startCursor);
}

/** Public commitment shown before play: hex sha256 of the server seed string. */
export function hashServerSeed(serverSeed: string): string {
  return bytesToHex(sha256(utf8ToBytes(serverSeed)));
}

/** New random seed as hex (server seeds: 32 bytes; default client seeds: 8 bytes). */
export function randomSeedHex(bytes = 32): string {
  return bytesToHex(randomBytes(bytes));
}

/** Fisher–Yates shuffle driven by the round's rng (consumes length − 1 floats). */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/** Index picked with probability weights[i] / sum(weights) (consumes 1 float). */
export function pickWeighted(rng: Rng, weights: readonly number[]): number {
  const total = weights.reduce((s, w) => s + w, 0);
  let x = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i];
    if (x < 0) return i;
  }
  return weights.length - 1;
}
