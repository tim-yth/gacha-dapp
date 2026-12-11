// Proofs for the play detail page: where a round (and its seed commitment) sits in an anchored
// batch, rebuilt from the stored leaves of that batch.
import type { AnchorProofDTO, SeedAnchorProofDTO } from '../../shared/api-types';
import { anchorTxUrl, merkleProof } from '../../shared/anchor';
import type { Env } from '../env';
import { anchorSettings, intervalMinutes } from './config';

interface ItemRow {
  anchor_id: string;
  idx: number;
  leaf: string;
  status: 'signed' | 'sent' | 'done' | 'failed';
  root: string;
  tx_hash: string;
  chain_id: number;
  contract: string;
  done_at: number | null;
}

/** The proof for one record, or null while it is in no live batch. */
export async function anchorProof(db: D1Database, kind: 'seed' | 'round', ref: string): Promise<AnchorProofDTO | null> {
  const it = await db
    .prepare(
      `SELECT i.anchor_id, i.idx, i.leaf, a.status, a.root, a.tx_hash, a.chain_id, a.contract, a.done_at
       FROM anchor_items i JOIN anchors a ON a.id = i.anchor_id WHERE i.kind = ? AND i.ref = ?`,
    )
    .bind(kind, ref)
    .first<ItemRow>();
  if (!it || it.status === 'failed') return null;
  const { results } = await db.prepare(`SELECT leaf FROM anchor_items WHERE anchor_id = ? ORDER BY idx`).bind(it.anchor_id).all<{ leaf: string }>();
  const done = it.status === 'done';
  return {
    status: done ? 'done' : 'pending',
    root: it.root,
    txHash: it.tx_hash,
    explorerUrl: done ? anchorTxUrl(it.chain_id, it.tx_hash) : null,
    contract: it.contract,
    chainId: it.chain_id,
    index: it.idx,
    proof: merkleProof(results.map((r) => r.leaf), it.idx),
    leaf: it.leaf,
    anchoredAt: done ? it.done_at : null,
  };
}

export interface PlayAnchors {
  anchor: AnchorProofDTO | null;
  seedAnchor: SeedAnchorProofDTO | null;
  anchorIntervalMinutes: number | null;
}

/** Anchoring info for a play detail. Never fails the page (e.g. before migration 0005 is applied). */
export async function playAnchors(env: Env, play: { id: string; seed_id: string; status: string }): Promise<PlayAnchors> {
  const s = anchorSettings(env);
  const out: PlayAnchors = { anchor: null, seedAnchor: null, anchorIntervalMinutes: s ? intervalMinutes(s) : null };
  try {
    if (play.status === 'settled') out.anchor = await anchorProof(env.DB, 'round', play.id);
    const seed = await anchorProof(env.DB, 'seed', play.seed_id);
    if (seed) {
      const row = await env.DB.prepare(`SELECT created_at FROM seeds WHERE id = ?`).bind(play.seed_id).first<{ created_at: number }>();
      if (row) out.seedAnchor = { ...seed, seedId: play.seed_id, seedCreatedAt: row.created_at };
    }
  } catch (e) {
    console.error('[anchor] play detail', e instanceof Error ? e.message : e);
  }
  return out;
}
