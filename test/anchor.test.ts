// On-chain anchoring: the shared leaf/tree/proof code, and the anchor job end to end against
// a fake chain (batching, interval, proofs for every record, nothing anchored twice, retries
// reuse the same signed transaction, failed batches release their records, play detail proofs).
import { encodeAbiParameters, keccak256, toHex } from 'viem';
import type { Hex } from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnchorChain, AnchorReceipt } from '../server/anchor/chain';
import { runAnchorJobs } from '../server/anchor/jobs';
import {
  ANCHORED_TOPIC, anchoredEvents, hashPair, jsonText, merkleProof, merkleRoot, roundLeaf, roundLeafFromView, seedLeaf, verifyProof,
} from '../shared/anchor';
import { createHarness, row } from './helpers';
import type { Harness, TestClient } from './helpers';

const CONTRACT = '0x1E01BCC84Fc8FA3E7D573dB86A661557e3f547D8';
const WALLET = '0x4444444444444444444444444444444444444444' as const;
const leafN = (i: number) => keccak256(toHex(`leaf-${i}`));

describe('leaves, tree and proofs (shared/anchor.ts)', () => {
  it('every proof verifies, for every tree size, and nothing else does', () => {
    for (let n = 1; n <= 33; n++) {
      const leaves = Array.from({ length: n }, (_, i) => leafN(i));
      const root = merkleRoot(leaves);
      for (let i = 0; i < n; i++) {
        const proof = merkleProof(leaves, i);
        expect(proof.length).toBeLessThanOrEqual(Math.ceil(Math.log2(n)));
        expect(verifyProof(leaves[i], proof, root)).toBe(true);
        expect(verifyProof(leafN(1000 + i), proof, root)).toBe(false);
      }
    }
    expect(verifyProof('nonsense', [], merkleRoot([leafN(0)]))).toBe(false);
  });

  it('hashes sorted pairs (OpenZeppelin MerkleProof): a single leaf is its own root', () => {
    const [a, b] = [leafN(1), leafN(2)];
    expect(hashPair(a, b)).toBe(hashPair(b, a));
    expect(merkleRoot([a, b])).toBe(keccak256((a < b ? a + b.slice(2) : b + a.slice(2)) as Hex));
    expect(merkleRoot([a])).toBe(a);
    expect(merkleProof([a], 0)).toEqual([]);
  });

  it('leaves follow the documented encoding and change with every field', () => {
    const hash = 'ab'.repeat(32);
    const seed = { seedId: 's1', serverSeedHash: hash, createdAt: 1_765_000_000_000 };
    expect(seedLeaf(seed)).toBe(
      keccak256(encodeAbiParameters([{ type: 'string' }, { type: 'string' }, { type: 'bytes32' }, { type: 'uint64' }], ['seed', 's1', `0x${hash}`, 1_765_000_000_000n])),
    );
    expect(seedLeaf({ ...seed, serverSeedHash: `0x${hash.toUpperCase()}` })).toBe(seedLeaf(seed));
    const round = {
      playId: 'p1', game: 'dice', serverSeedHash: hash, clientSeed: '你好 seed', nonce: 3, paramsJson: jsonText({ mult: 2 }),
      actionsJson: jsonText([]), stakeCents: 150, payoutCents: 300, settledAt: 1_765_000_000_123,
    };
    const base = roundLeaf(round);
    const changes: Partial<typeof round>[] = [
      { playId: 'p2' }, { game: 'crash' }, { serverSeedHash: 'cd'.repeat(32) }, { clientSeed: '你好 seeD' }, { nonce: 4 },
      { paramsJson: jsonText({ mult: 2.01 }) }, { actionsJson: jsonText([{ type: 'stand' }]) }, { stakeCents: 151 }, { payoutCents: 299 }, { settledAt: 1_765_000_000_124 },
    ];
    for (const c of changes) expect(roundLeaf({ ...round, ...c })).not.toBe(base);
    expect(seedLeaf({ ...seed, createdAt: seed.createdAt + 1 })).not.toBe(seedLeaf(seed));
  });

  it('reads Anchored events of the contract only', () => {
    const root = leafN(7);
    const data = encodeAbiParameters([{ type: 'uint32' }, { type: 'uint64' }], [12, 40n]);
    const log = { address: CONTRACT.toLowerCase(), topics: [ANCHORED_TOPIC, root], data };
    expect(anchoredEvents([log], CONTRACT)).toEqual([{ root, count: 12, firstSeq: 40 }]);
    expect(anchoredEvents([{ ...log, address: WALLET }], CONTRACT)).toEqual([]);
    expect(anchoredEvents([{ ...log, topics: [leafN(1), root] }], CONTRACT)).toEqual([]);
  });
});

interface SignedAnchor { root: Hex; count: number; firstSeq: number; nonce: number; hash: Hex }

class FakeAnchorChain implements AnchorChain {
  head = 5_000;
  minedNonce = 0;
  balance = 10n ** 17n;
  signed = new Map<string, SignedAnchor>();
  receipts = new Map<string, AnchorReceipt>();
  broadcasts: Hex[] = [];
  signs = 0;
  /** Throw on the next n broadcasts (node down). */
  failBroadcasts = 0;
  /** Mine broadcasts right away; false = they sit in the mempool. */
  mine = true;
  revertNext = false;
  /** Throw on every receipt() call (RPC down). */
  rpcDown = false;

  async blockNumber() {
    return this.head;
  }
  async receipt(h: Hex) {
    if (this.rpcDown) throw new Error('rpc down');
    return this.receipts.get(h) ?? null;
  }
  address(): `0x${string}` | null {
    return WALLET;
  }
  async nonce() {
    return this.minedNonce;
  }
  async nativeBalance() {
    return this.balance;
  }
  async signAnchor(root: Hex, count: number, firstSeq: number, nonce: number) {
    this.signs++;
    const hash = keccak256(toHex(`anchor-${root}-${count}-${firstSeq}-${nonce}`));
    const raw = toHex(`raw:${hash}`) as Hex;
    this.signed.set(raw, { root, count, firstSeq, nonce, hash });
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
    if (this.receipts.has(tx.hash) || tx.nonce !== this.minedNonce) return;
    this.minedNonce++;
    const blockNumber = ++this.head;
    const reverted = this.revertNext;
    this.revertNext = false;
    this.receipts.set(tx.hash, {
      status: reverted ? 'reverted' : 'success',
      blockNumber,
      events: reverted ? [] : [{ root: tx.root.toLowerCase() as Hex, count: tx.count, firstSeq: tx.firstSeq }],
    });
  }
  /** Roots written on chain so far (successful transactions). */
  roots(): string[] {
    return [...this.receipts.values()].flatMap((r) => r.events.map((e) => e.root));
  }
}

const MIN = 60_000;
let h: Harness;
let chain: FakeAnchorChain;
const ANCHOR_ENV = { ANCHOR: 'on', ANCHOR_CONTRACT: CONTRACT, ANCHOR_CHAIN_ID: '97', ANCHOR_INTERVAL_MINUTES: '10' };

beforeAll(async () => {
  chain = new FakeAnchorChain();
  h = await createHarness({ env: ANCHOR_ENV });
});
afterAll(async () => {
  await h.dispose();
});

/** One cron run; sleeping moves the test clock and lets blocks pass. */
function cron(c: AnchorChain = chain, env: Record<string, string> = {}) {
  return runAnchorJobs({ ...h.env, ...env, ANCHOR_KEY: 'unused-by-fake' }, {
    now: () => h.clock.now,
    sleep: async (ms) => {
      h.clock.now += ms;
      chain.head += 2;
    },
    chain: () => c,
  });
}

const play = (p: TestClient, mult: number) => p.post('/api/games/dice/start', { amount: 1.5, params: { mult } });

async function totals() {
  return (await row<{ records: number; items: number; free: number }>(
    h.db,
    `SELECT (SELECT COUNT(*) FROM seeds) + (SELECT COUNT(*) FROM plays WHERE status = 'settled') AS records,
       (SELECT COUNT(*) FROM anchor_items) AS items,
       (SELECT COUNT(*) FROM seeds WHERE anchor_id IS NULL) + (SELECT COUNT(*) FROM plays WHERE status = 'settled' AND anchor_id IS NULL) AS free`,
  ))!;
}

/** Done batches are numbered back to back, their stored leaves rebuild the on-chain root, and every record's proof verifies. */
async function expectAllProofsValid() {
  const { results: batches } = await h.db
    .prepare(`SELECT id, root, count, first_seq FROM anchors WHERE status = 'done' ORDER BY first_seq`)
    .all<{ id: string; root: string; count: number; first_seq: number }>();
  let seq = 0;
  for (const a of batches) {
    expect(a.first_seq).toBe(seq);
    seq += a.count;
    const { results } = await h.db.prepare(`SELECT idx, leaf FROM anchor_items WHERE anchor_id = ? ORDER BY idx`).bind(a.id).all<{ idx: number; leaf: string }>();
    expect(results.map((r) => r.idx)).toEqual([...Array(a.count).keys()]);
    const leaves = results.map((r) => r.leaf);
    expect(merkleRoot(leaves)).toBe(a.root);
    expect(chain.roots()).toContain(a.root);
    leaves.forEach((l, i) => expect(verifyProof(l, merkleProof(leaves, i), a.root)).toBe(true));
  }
  return batches.length;
}

describe('anchor job', () => {
  let p: TestClient;
  let firstPlay: string;
  let handId: string;

  it('before the first batch, play detail says anchoring is on and nothing is anchored yet', async () => {
    p = h.client();
    await p.boot();
    firstPlay = (await play(p, 2)).body.play.id;
    await play(p, 0);
    handId = (await p.post('/api/games/blackjack/start', { amount: 1, params: {} })).body.play.id; // stays active
    const d = (await p.get(`/api/plays/${firstPlay}`)).body;
    expect(d).toMatchObject({ anchor: null, seedAnchor: null, anchorIntervalMinutes: 10 });
  });

  it('puts every seed commitment and settled round in one batch, confirmed on chain', async () => {
    await h.client().boot(); // another account: one more seed
    const before = await totals();
    const r = await cron();
    expect(r).toMatchObject({ ran: true, batched: before.records, confirmed: before.records });
    expect(await totals()).toMatchObject({ items: before.records, free: 0 });
    expect(await row(h.db, `SELECT anchor_id FROM plays WHERE id = ?`, handId)).toEqual({ anchor_id: null }); // active rounds wait
    expect(await expectAllProofsValid()).toBe(1);
    expect(chain.signs).toBe(1);
  });

  it('play detail returns a proof the browser can re-derive and check', async () => {
    const d = (await p.get(`/api/plays/${firstPlay}`)).body;
    expect(d.play.fairness.serverSeed).toBeNull(); // checkable before the server seed is revealed: the leaf is public data only
    expect(d.anchor).toMatchObject({ status: 'done', chainId: 97, contract: CONTRACT });
    expect(d.anchor.explorerUrl).toBe(`https://testnet.bscscan.com/tx/${d.anchor.txHash}`);
    expect(roundLeafFromView(d)).toBe(d.anchor.leaf);
    expect(verifyProof(d.anchor.leaf, d.anchor.proof, d.anchor.root)).toBe(true);
    expect(chain.roots()).toContain(d.anchor.root);
    const s = d.seedAnchor;
    expect(seedLeaf({ seedId: s.seedId, serverSeedHash: d.play.fairness.serverSeedHash, createdAt: s.seedCreatedAt })).toBe(s.leaf);
    expect(verifyProof(s.leaf, s.proof, s.root)).toBe(true);
    // A changed record no longer matches what was anchored.
    expect(roundLeafFromView({ ...d, play: { ...d.play, payout: d.play.payout + 0.01 } })).not.toBe(d.anchor.leaf);
  });

  it('waits for ANCHOR_INTERVAL_MINUTES before the next batch, and never anchors a record twice', async () => {
    await p.post(`/api/plays/${handId}/act`, { action: { type: 'stand' }, step: 0 });
    await play(p, 1);
    expect(await cron()).toMatchObject({ ran: true, batched: 0 }); // interval not reached
    expect((await totals()).free).toBe(2);
    h.clock.now += 9 * MIN;
    expect(await cron()).toMatchObject({ batched: 0 });
    h.clock.now += MIN;
    expect(await cron()).toMatchObject({ batched: 2, confirmed: 2 });
    h.clock.now += 10 * MIN;
    expect(await cron()).toMatchObject({ batched: 0 }); // nothing new: no batch
    const t = await totals();
    expect(t).toMatchObject({ items: t.records, free: 0 });
    expect(await expectAllProofsValid()).toBe(2);
    const hand = (await p.get(`/api/plays/${handId}`)).body;
    expect(hand.anchor.status).toBe('done');
    expect(roundLeafFromView(hand)).toBe(hand.anchor.leaf); // multi-step round: actions are part of the leaf
  });

  it('never sends twice: a failed broadcast is retried with the same signed transaction', async () => {
    await play(p, 3);
    h.clock.now += 10 * MIN;
    const signs = chain.signs;
    chain.failBroadcasts = 1_000; // node down for the whole run
    expect(await cron()).toMatchObject({ batched: 1, confirmed: 0 });
    const a = (await row<{ id: string; status: string; reason: string; raw_tx: string }>(h.db, `SELECT * FROM anchors ORDER BY created_at DESC LIMIT 1`))!;
    expect(a.status).toBe('signed');
    expect(a.reason).toMatch(/自動重試/);
    chain.failBroadcasts = 0;
    expect(await cron()).toMatchObject({ batched: 0, confirmed: 1 }); // follows the batch in flight, no interval needed
    expect(chain.signs).toBe(signs + 1);
    expect(chain.broadcasts.filter((b) => b === a.raw_tx)).toHaveLength(1);
    expect((await row(h.db, `SELECT status FROM anchors WHERE id = ?`, a.id))!.status).toBe('done');
    expect(await expectAllProofsValid()).toBe(3);
  });

  it('a batch that reverts releases its records into the next batch', async () => {
    const id = (await play(p, 4)).body.play.id;
    h.clock.now += 10 * MIN;
    chain.revertNext = true;
    expect(await cron()).toMatchObject({ batched: 1, confirmed: 0 });
    const failed = (await row<{ id: string; status: string }>(h.db, `SELECT id, status FROM anchors ORDER BY created_at DESC LIMIT 1`))!;
    expect(failed.status).toBe('failed');
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM anchor_items WHERE anchor_id = ?`, failed.id)).toEqual({ n: 0 });
    expect((await p.get(`/api/plays/${id}`)).body.anchor).toBeNull();
    h.clock.now += 10 * MIN;
    expect(await cron()).toMatchObject({ batched: 1, confirmed: 1 });
    expect((await p.get(`/api/plays/${id}`)).body.anchor.status).toBe('done');
    expect(await expectAllProofsValid()).toBe(4);
  });

  it('keeps following a batch in flight every run; an RPC outage is reported, not thrown', async () => {
    await play(p, 5);
    h.clock.now += 10 * MIN;
    chain.mine = false;
    expect(await cron()).toMatchObject({ batched: 1, confirmed: 0 });
    const a = (await row<{ id: string; status: string; raw_tx: Hex }>(h.db, `SELECT * FROM anchors ORDER BY created_at DESC LIMIT 1`))!;
    expect(a.status).toBe('sent');
    const pending = (await p.get(`/api/plays/${(await row<{ id: string }>(h.db, `SELECT id FROM plays ORDER BY id DESC LIMIT 1`))!.id}`)).body.anchor;
    expect(pending).toMatchObject({ status: 'pending', explorerUrl: null });
    chain.rpcDown = true;
    const r = await cron();
    expect(r.ran).toBe(true);
    expect(r.error).toMatch(/rpc down/);
    chain.rpcDown = false;
    chain.mine = true;
    chain.mineTx(a.raw_tx);
    expect(await cron()).toMatchObject({ ran: true, confirmed: 1 }); // lease was released
    expect(await expectAllProofsValid()).toBe(5);
  });

  it('runs one at a time, and does nothing when off or without a key', async () => {
    const [x, y] = await Promise.all([cron(), cron()]);
    expect([x.ran, y.ran].sort()).toEqual([false, true]);
    expect(await cron(chain, { ANCHOR: 'off' })).toMatchObject({ ran: false });
    expect(await cron(chain, { ANCHOR_CONTRACT: 'nope' })).toMatchObject({ ran: false });
    const keyless = new FakeAnchorChain();
    keyless.address = () => null;
    expect(await cron(keyless)).toMatchObject({ ran: false, error: 'ANCHOR_KEY is not set' });
  });
});
