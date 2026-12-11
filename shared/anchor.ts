// On-chain anchoring, the part shared by the server (to build batches and proofs) and the
// browser (to re-check a round): how a record becomes a leaf, the Merkle tree over a batch,
// proofs, and reading the Anchored event. The exact encoding is documented in
// docs/anchor/README.md — keep the two in step.
//
//   seed  leaf = keccak256(abi.encode("seed", seedId, serverSeedHash, createdAt))
//   round leaf = keccak256(abi.encode("round", playId, game, serverSeedHash, clientSeed, nonce,
//                  keccak256(paramsJson), keccak256(actionsJson), stakeCents, payoutCents, settledAt))
//
// Tree: each parent is keccak256 of its two children, smaller one first (OpenZeppelin's
// MerkleProof), and an odd node at the end of a level moves up unchanged. A proof is the
// list of siblings from the leaf up, so MerkleProof.verify(proof, root, leaf) checks it.
import { concat, decodeAbiParameters, encodeAbiParameters, keccak256, stringToHex } from 'viem';

export type Hex = `0x${string}`;

/** The parts of StarBoxAnchor (contracts/anchor/StarBoxAnchor.sol) the app uses. */
export const ANCHOR_ABI = [
  {
    type: 'function',
    name: 'anchor',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'root', type: 'bytes32' },
      { name: 'count', type: 'uint32' },
      { name: 'firstSeq', type: 'uint64' },
    ],
    outputs: [],
  },
  {
    type: 'event',
    name: 'Anchored',
    anonymous: false,
    inputs: [
      { name: 'root', type: 'bytes32', indexed: true },
      { name: 'count', type: 'uint32', indexed: false },
      { name: 'firstSeq', type: 'uint64', indexed: false },
    ],
  },
  { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
] as const;

/** topics[0] of Anchored(bytes32,uint32,uint64). */
export const ANCHORED_TOPIC: Hex = keccak256(stringToHex('Anchored(bytes32,uint32,uint64)'));

/** Chains anchoring can use: block explorer and a public JSON-RPC node (browsers may call it). */
export const ANCHOR_CHAINS: Record<number, { name: string; explorer: string; rpc: string }> = {
  97: { name: 'BNB Smart Chain 測試網', explorer: 'https://testnet.bscscan.com', rpc: 'https://bsc-testnet-rpc.publicnode.com' },
  56: { name: 'BNB Smart Chain', explorer: 'https://bscscan.com', rpc: 'https://bsc-rpc.publicnode.com' },
};

export function anchorTxUrl(chainId: number, txHash: string): string | null {
  const c = ANCHOR_CHAINS[chainId];
  return c ? `${c.explorer}/tx/${txHash}` : null;
}

/** A 32-byte value as 0x + 64 lowercase hex characters (accepts it with or without 0x). */
export function toBytes32(h: string): Hex {
  const s = /^0x/i.test(h) ? h.slice(2) : h;
  if (!/^[0-9a-fA-F]{64}$/.test(s)) throw new Error('not a 32-byte hex value');
  return `0x${s.toLowerCase()}`;
}

/** The JSON text params and actions are hashed as: JSON.stringify of the value the API returns. */
export function jsonText(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

function u64(n: number): bigint {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`not a whole number ≥ 0: ${n}`);
  return BigInt(n);
}

export interface SeedLeafInput {
  seedId: string;
  /** sha256 of the server seed, 64 hex characters (the fingerprint shown before play). */
  serverSeedHash: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export interface RoundLeafInput {
  playId: string;
  game: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  /** jsonText(params) and jsonText(actions). */
  paramsJson: string;
  actionsJson: string;
  stakeCents: number;
  payoutCents: number;
  /** Epoch milliseconds. */
  settledAt: number;
}

export function seedLeaf(x: SeedLeafInput): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: 'string' }, { type: 'string' }, { type: 'bytes32' }, { type: 'uint64' }],
      ['seed', x.seedId, toBytes32(x.serverSeedHash), u64(x.createdAt)],
    ),
  );
}

export function roundLeaf(x: RoundLeafInput): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'string' }, { type: 'string' }, { type: 'string' }, { type: 'bytes32' }, { type: 'string' }, { type: 'uint64' },
        { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint64' }, { type: 'uint64' }, { type: 'uint64' },
      ],
      [
        'round', x.playId, x.game, toBytes32(x.serverSeedHash), x.clientSeed, u64(x.nonce),
        keccak256(stringToHex(x.paramsJson)), keccak256(stringToHex(x.actionsJson)),
        u64(x.stakeCents), u64(x.payoutCents), u64(x.settledAt),
      ],
    ),
  );
}

/** Parent of two nodes: keccak256 of the smaller one followed by the larger one. */
export function hashPair(a: Hex, b: Hex): Hex {
  return a < b ? keccak256(concat([a, b])) : keccak256(concat([b, a]));
}

/** Every level of the tree, the leaves first and the root last. */
export function merkleLevels(leaves: readonly string[]): Hex[][] {
  if (leaves.length === 0) throw new Error('a tree needs at least one leaf');
  const levels: Hex[][] = [leaves.map(toBytes32)];
  for (let cur = levels[0]; cur.length > 1; ) {
    const next: Hex[] = [];
    for (let i = 0; i < cur.length; i += 2) next.push(i + 1 < cur.length ? hashPair(cur[i], cur[i + 1]) : cur[i]);
    levels.push(next);
    cur = next;
  }
  return levels;
}

export function merkleRoot(leaves: readonly string[]): Hex {
  const levels = merkleLevels(leaves);
  return levels[levels.length - 1][0];
}

/** Siblings of leaves[index] from the bottom up (levels where it has no sibling are skipped). */
export function merkleProof(leaves: readonly string[], index: number): Hex[] {
  if (!Number.isInteger(index) || index < 0 || index >= leaves.length) throw new Error('leaf index out of range');
  const levels = merkleLevels(leaves);
  const proof: Hex[] = [];
  let i = index;
  for (const level of levels.slice(0, -1)) {
    const sibling = i ^ 1;
    if (sibling < level.length) proof.push(level[sibling]);
    i >>= 1;
  }
  return proof;
}

/** Does folding the proof into the leaf give the root? (False on malformed input.) */
export function verifyProof(leaf: string, proof: readonly string[], root: string): boolean {
  try {
    let h = toBytes32(leaf);
    for (const p of proof) h = hashPair(h, toBytes32(p));
    return h === toBytes32(root);
  } catch {
    return false;
  }
}

export interface AnchoredEvent {
  root: Hex;
  count: number;
  firstSeq: number;
}

/** A log as JSON-RPC returns it (eth_getTransactionReceipt), or as viem does. */
export interface RawLog {
  address: string;
  topics: readonly string[];
  data: string;
}

/** The Anchored events `contract` emitted among a transaction's logs. */
export function anchoredEvents(logs: readonly RawLog[], contract: string): AnchoredEvent[] {
  const out: AnchoredEvent[] = [];
  for (const l of logs) {
    if (l.address.toLowerCase() !== contract.toLowerCase() || l.topics.length !== 2 || l.topics[0].toLowerCase() !== ANCHORED_TOPIC) continue;
    try {
      const [count, firstSeq] = decodeAbiParameters([{ type: 'uint32' }, { type: 'uint64' }], l.data as Hex);
      out.push({ root: toBytes32(l.topics[1]), count: Number(count), firstSeq: Number(firstSeq) });
    } catch {
      // Not an event of ours.
    }
  }
  return out;
}

/** What the play detail API returns that a round leaf is made of. */
export interface RoundRecordView {
  play: {
    id: string;
    game: string;
    params: unknown;
    stake: number;
    payout: number | null;
    settledAt: number | null;
    fairness: { serverSeedHash: string; clientSeed: string; nonce: number };
  };
  actions: unknown[];
}

/** The round leaf re-derived from GET /api/plays/:id (USDT amounts back to whole cents). */
export function roundLeafFromView(v: RoundRecordView): Hex {
  const p = v.play;
  return roundLeaf({
    playId: p.id,
    game: p.game,
    serverSeedHash: p.fairness.serverSeedHash,
    clientSeed: p.fairness.clientSeed,
    nonce: p.fairness.nonce,
    paramsJson: jsonText(p.params),
    actionsJson: jsonText(v.actions),
    stakeCents: Math.round(p.stake * 100),
    payoutCents: Math.round((p.payout ?? 0) * 100),
    settledAt: p.settledAt ?? 0,
  });
}
