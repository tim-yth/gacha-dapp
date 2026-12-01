// Seed pairs: one active pair per account; rotating reveals the old server seed.
import { hashServerSeed, randomSeedHex } from '../shared/fair';
import type { SeedRow } from './db';
import { newId } from './util';

export function insertSeed(db: D1Database, accountId: string, now: number, clientSeed?: string): D1PreparedStatement {
  const serverSeed = randomSeedHex(32);
  return db
    .prepare(
      `INSERT INTO seeds (id, account_id, server_seed, server_seed_hash, client_seed, nonce, status, created_at)
       VALUES (?, ?, ?, ?, ?, 0, 'active', ?)`,
    )
    .bind(newId(now), accountId, serverSeed, hashServerSeed(serverSeed), clientSeed ?? randomSeedHex(8), now);
}

export async function activeSeed(db: D1Database, accountId: string, now: number): Promise<SeedRow> {
  const q = db.prepare(`SELECT * FROM seeds WHERE account_id = ? AND status = 'active'`).bind(accountId);
  const row = await q.first<SeedRow>();
  if (row) return row;
  // Every account gets a pair at creation; recreate defensively (unique index keeps it single).
  await insertSeed(db, accountId, now).run().catch(() => undefined);
  const again = await q.first<SeedRow>();
  if (!again) throw new Error(`no active seed for ${accountId}`);
  return again;
}
