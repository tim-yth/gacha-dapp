// Provably fair seeds: show the active pair, change the client seed, rotate (reveal) pairs.
// Each pair keeps one client seed for its whole life: changing the client seed starts a new pair
// (the old server seed is revealed), so every revealed entry verifies all of its rounds.
import type { FairnessDTO, FairnessResponse } from '../shared/api-types';
import type { SeedRow } from './db';
import { abortIf, batchFailure, PLAY_SELECT } from './db';
import type { PlayRow } from './db';
import type { C } from './env';
import { fail, MSG } from './errors';
import { roundFor, settleDue } from './rounds';
import { activeSeed, insertSeed } from './seeds';

export async function fairnessDto(c: C, accountId: string): Promise<FairnessDTO> {
  const db = c.env.DB;
  const active = await activeSeed(db, accountId, c.var.deps.now());
  const { results } = await db
    .prepare(
      `SELECT server_seed, server_seed_hash, client_seed, nonce, revealed_at FROM seeds
       WHERE account_id = ? AND status = 'revealed' AND nonce > 0 ORDER BY id DESC LIMIT 50`,
    )
    .bind(accountId)
    .all<SeedRow>();
  return {
    active: { serverSeedHash: active.server_seed_hash, clientSeed: active.client_seed, nonce: active.nonce },
    revealed: results.map((r) => ({
      serverSeed: r.server_seed,
      serverSeedHash: r.server_seed_hash,
      clientSeed: r.client_seed,
      nonces: r.nonce,
      revealedAt: r.revealed_at ?? 0,
    })),
  };
}

/** 1–64 printable characters (letters of any script, digits, punctuation, symbols, spaces). */
export function parseClientSeed(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  const n = [...s].length;
  if (n < 1 || n > 64 || !/^[\p{L}\p{M}\p{N}\p{P}\p{S} ]+$/u.test(s)) fail(400, 'BAD_INPUT', '你的種子要是 1 到 64 個字，不能有換行或特殊控制字元。');
  return s;
}

/** Reveal the active server seed and start a new pair (refused while any round is active). */
export async function rotateSeeds(c: C, accountId: string, clientSeed?: string): Promise<FairnessResponse> {
  const db = c.env.DB;
  await settleDue(c, accountId);
  const now = c.var.deps.now();
  const current = await activeSeed(db, accountId, now);
  try {
    await db.batch([
      abortIf(db, `EXISTS (SELECT 1 FROM plays WHERE account_id = ? AND status = 'active')`, accountId),
      db.prepare(`UPDATE seeds SET status = 'revealed', revealed_at = ? WHERE account_id = ? AND status = 'active'`).bind(now, accountId),
      insertSeed(db, accountId, now, clientSeed ?? current.client_seed),
    ]);
  } catch (e) {
    if (batchFailure(e) !== 'guard') throw e;
    const active = await db.prepare(`${PLAY_SELECT} WHERE p.account_id = ? AND p.status = 'active' ORDER BY p.id DESC`).bind(accountId).first<PlayRow>();
    fail(409, 'ROUND_ACTIVE', MSG.roundsActive, active ? { round: await roundFor(c, active) } : undefined);
  }
  return { ok: true, fairness: await fairnessDto(c, accountId) };
}
