import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createRng, hashServerSeed, shuffle } from './fair';

// Reference: Stake-style floats computed with Node's own HMAC.
function refFloats(server: string, client: string, nonce: number, n: number): number[] {
  const out: number[] = [];
  for (let r = 0; out.length < n; r++) {
    const b = createHmac('sha256', server).update(`${client}:${nonce}:${r}`).digest();
    for (let o = 0; o < 32 && out.length < n; o += 4) out.push(b[o] / 256 + b[o + 1] / 65536 + b[o + 2] / 16777216 + b[o + 3] / 4294967296);
  }
  return out;
}

describe('fair rng', () => {
  it('matches the reference HMAC float stream across blocks', () => {
    const rng = createRng('server-seed-abc', 'client-xyz', 7);
    const got = Array.from({ length: 20 }, () => rng.next());
    expect(got).toEqual(refFloats('server-seed-abc', 'client-xyz', 7, 20));
    expect(rng.cursor).toBe(20);
  });
  it('resumes mid-stream from a cursor', () => {
    const a = createRng('s', 'c', 1);
    const first = Array.from({ length: 13 }, () => a.next());
    const b = createRng('s', 'c', 1, 9);
    expect(b.next()).toBe(first[9]);
  });
  it('hashes the server seed as hex sha256', () => {
    expect(hashServerSeed('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('shuffles deterministically', () => {
    const x = shuffle(createRng('s', 'c', 2), [1, 2, 3, 4, 5, 6]);
    const y = shuffle(createRng('s', 'c', 2), [1, 2, 3, 4, 5, 6]);
    expect(x).toEqual(y);
    expect([...x].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
