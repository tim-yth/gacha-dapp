// The anchor job (worker/money-cron.ts, every 5 minutes — server/money/cron-plan.ts — own lease).
// Each run follows the batch in flight until it is confirmed (or for RUN_MS; the next run 5 minutes
// later goes on with it, re-sending it if needed); and when the last batch is at
// least ANCHOR_INTERVAL_MINUTES old and there are new records, it puts the oldest ones
// (seed commitments and settled rounds, up to BATCH_MAX) into a Merkle tree and writes the
// root on chain with StarBoxAnchor.anchor(root, count, firstSeq).
//
// Like withdrawals, a batch is signed (nonce fixed) and stored together with its records in
// one D1 batch before it is broadcast, so a retry only re-sends the same transaction, and
// only one batch is ever in flight. A record goes into one live batch only (UNIQUE kind+ref);
// a batch that fails on chain releases its records for the next one.
import type { Hex } from 'viem';
import { jsonText, merkleRoot, roundLeaf, seedLeaf } from '../../shared/anchor';
import { abortIf, batchFailure } from '../db';
import type { Env } from '../env';
import { newId, parseJson } from '../util';
import type { AnchorChain } from './chain';
import type { AnchorSettings } from './config';
import { anchorSettings } from './config';

export interface AnchorCtx {
  db: D1Database;
  settings: AnchorSettings;
  chain: AnchorChain;
  now(): number;
}

export interface AnchorRow {
  id: string;
  chain_id: number;
  contract: string;
  first_seq: number;
  count: number;
  root: Hex;
  status: 'signed' | 'sent' | 'done' | 'failed';
  reason: string | null;
  nonce: number;
  raw_tx: Hex;
  tx_hash: Hex;
  block_number: number | null;
  created_at: number;
  updated_at: number;
  sent_at: number | null;
  done_at: number | null;
}

export interface AnchorItem {
  kind: 'seed' | 'round';
  ref: string;
  /** Creation time (seed) or settlement time (round): the batch order. */
  at: number;
  leaf: Hex;
}

const LEASE = 'anchor-cron';
const RUN_MS = 40_000;
const LEASE_MS = 90_000;
/** Re-send a broadcast transaction that hasn't been mined after this long. */
const REBROADCAST_MS = 60_000;
/** Flag a transaction that still isn't mined after this long. */
const STUCK_MS = 15 * 60_000;
/** The anchor wallet moved past this nonce this long ago without mining ours: it never will be. */
const NONCE_GONE_MS = 3 * 60_000;
/** Keep at least this much BNB for fees (0.0002 BNB, many anchors' worth). */
const MIN_GAS_WEI = 200_000_000_000_000n;
const POLL_MS = 2_000;

async function acquire(db: D1Database, holder: string, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      `INSERT INTO leases (name, holder, until) VALUES (?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, until = excluded.until WHERE leases.until < ?`,
    )
    .bind(LEASE, holder, now + LEASE_MS, now)
    .run();
  return r.meta.changes === 1;
}

async function release(db: D1Database, holder: string): Promise<void> {
  await db.prepare(`UPDATE leases SET until = 0 WHERE name = ? AND holder = ?`).bind(LEASE, holder).run();
}

interface SeedPick { id: string; server_seed_hash: string; created_at: number }
interface PlayPick {
  id: string; game: string; server_seed_hash: string; client_seed: string; nonce: number; params_json: string;
  actions_json: string; stake_cents: number; payout_cents: number | null; settled_at: number;
}

/** The oldest records not in a batch yet, in batch order (time, seeds before rounds, id). */
export async function pendingItems(db: D1Database, limit: number): Promise<AnchorItem[]> {
  const [seeds, plays] = await db.batch([
    db.prepare(`SELECT id, server_seed_hash, created_at FROM seeds WHERE anchor_id IS NULL ORDER BY created_at, id LIMIT ?`).bind(limit),
    db
      .prepare(
        `SELECT p.id, p.game, s.server_seed_hash, p.client_seed, p.nonce, p.params_json, p.actions_json, p.stake_cents, p.payout_cents, p.settled_at
         FROM plays p JOIN seeds s ON s.id = p.seed_id WHERE p.status = 'settled' AND p.anchor_id IS NULL ORDER BY p.settled_at, p.id LIMIT ?`,
      )
      .bind(limit),
  ]);
  const items: AnchorItem[] = [];
  const add = (make: () => AnchorItem, ref: string) => {
    try {
      items.push(make());
    } catch (e) {
      console.error('[anchor] skipped a record that cannot be encoded', ref, e instanceof Error ? e.message : e);
    }
  };
  for (const s of seeds.results as SeedPick[]) {
    add(() => ({ kind: 'seed', ref: s.id, at: s.created_at, leaf: seedLeaf({ seedId: s.id, serverSeedHash: s.server_seed_hash, createdAt: s.created_at }) }), s.id);
  }
  for (const p of plays.results as PlayPick[]) {
    add(
      () => ({
        kind: 'round',
        ref: p.id,
        at: p.settled_at,
        leaf: roundLeaf({
          playId: p.id,
          game: p.game,
          serverSeedHash: p.server_seed_hash,
          clientSeed: p.client_seed,
          nonce: p.nonce,
          // Exactly what the play detail API returns, re-serialised (docs/anchor/README.md).
          paramsJson: jsonText(parseJson(p.params_json, null)),
          actionsJson: jsonText(parseJson(p.actions_json, [])),
          stakeCents: p.stake_cents,
          payoutCents: p.payout_cents ?? 0,
          settledAt: p.settled_at,
        }),
      }),
      p.id,
    );
  }
  items.sort((x, y) => x.at - y.at || (x.kind === y.kind ? 0 : x.kind === 'seed' ? -1 : 1) || (x.ref < y.ref ? -1 : x.ref > y.ref ? 1 : 0));
  return items.slice(0, limit);
}

async function load(db: D1Database, id: string): Promise<AnchorRow | null> {
  return db.prepare(`SELECT * FROM anchors WHERE id = ?`).bind(id).first<AnchorRow>();
}

async function setReason(a: AnchorCtx, id: string, reason: string): Promise<void> {
  await a.db.prepare(`UPDATE anchors SET reason = ?, updated_at = ? WHERE id = ?`).bind(reason, a.now(), id).run();
}

/** A batch that can't land: mark it failed and release its records for the next batch. */
async function fail(a: AnchorCtx, row: AnchorRow, reason: string): Promise<true> {
  const now = a.now();
  try {
    await a.db.batch([
      abortIf(a.db, `NOT EXISTS (SELECT 1 FROM anchors WHERE id = ? AND status IN ('signed', 'sent'))`, row.id),
      a.db.prepare(`UPDATE anchors SET status = 'failed', reason = ?, updated_at = ?, done_at = ? WHERE id = ?`).bind(reason, now, now, row.id),
      a.db.prepare(`UPDATE plays SET anchor_id = NULL WHERE id IN (SELECT ref FROM anchor_items WHERE anchor_id = ? AND kind = 'round')`).bind(row.id),
      a.db.prepare(`UPDATE seeds SET anchor_id = NULL WHERE id IN (SELECT ref FROM anchor_items WHERE anchor_id = ? AND kind = 'seed')`).bind(row.id),
      a.db.prepare(`DELETE FROM anchor_items WHERE anchor_id = ?`).bind(row.id),
    ]);
  } catch (e) {
    if (batchFailure(e) !== 'guard') throw e; // already finished elsewhere
  }
  console.error('[anchor] batch failed', row.id, reason);
  return true;
}

/** Follow an in-flight batch once. True once it is finished (done or failed). */
async function settleInFlight(a: AnchorCtx, row: AnchorRow, wallet: `0x${string}`): Promise<boolean> {
  const now = a.now();
  const r = await a.chain.receipt(row.tx_hash);
  if (r) {
    if (r.status === 'reverted') return fail(a, row, '鏈上交易沒有成功');
    if ((await a.chain.blockNumber()) - r.blockNumber + 1 < a.settings.confirmations) return false;
    const root = row.root.toLowerCase();
    if (!r.events.some((e) => e.root === root && e.count === row.count && e.firstSeq === row.first_seq)) {
      return fail(a, row, '交易裡找不到這一批的紀錄');
    }
    await a.db
      .prepare(`UPDATE anchors SET status = 'done', block_number = ?, done_at = ?, updated_at = ?, reason = NULL WHERE id = ? AND status IN ('signed', 'sent')`)
      .bind(r.blockNumber, now, now, row.id)
      .run();
    return true;
  }
  // Not mined. If the anchor wallet already used this nonce for something else, it never
  // will be (checked only after a while: load-balanced public nodes can lag a few blocks).
  const since = row.sent_at ?? row.updated_at;
  if (now - since > NONCE_GONE_MS && (await a.chain.nonce(wallet)) > row.nonce && !(await a.chain.receipt(row.tx_hash))) {
    return fail(a, row, '交易沒有送出（順序號已被使用）');
  }
  if (row.status === 'signed' || (row.sent_at !== null && now - row.sent_at > REBROADCAST_MS)) {
    try {
      await a.chain.broadcast(row.raw_tx);
      await a.db
        .prepare(`UPDATE anchors SET status = 'sent', sent_at = COALESCE(sent_at, ?), updated_at = ? WHERE id = ? AND status IN ('signed', 'sent')`)
        .bind(now, now, row.id)
        .run();
    } catch (e) {
      await setReason(a, row.id, `送出時出錯，會自動重試：${e instanceof Error ? e.message.slice(0, 120) : 'unknown'}`);
    }
  }
  if (now - since > STUCK_MS) await setReason(a, row.id, '交易很久沒有上鏈，請人工確認');
  return false;
}

/** Keep following a batch until it is finished (true) or the run is out of time (false). */
async function follow(a: AnchorCtx, id: string, wallet: `0x${string}`, deadline: number, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  for (;;) {
    const cur = await load(a.db, id);
    if (!cur || cur.status === 'done' || cur.status === 'failed') return true;
    if (await settleInFlight(a, cur, wallet)) return true;
    if (a.now() + POLL_MS >= deadline) return false;
    await sleep(POLL_MS);
  }
}

export interface AnchorStep {
  /** Records whose batch was confirmed in this run. */
  confirmed: number;
  /** Records put into a new batch in this run. */
  batched: number;
  /** Why no new batch could be signed (operator attention). */
  error?: string;
}

/** One run's work: finish the batch in flight, then maybe start (and follow) a new one. */
export async function processAnchors(a: AnchorCtx, wallet: `0x${string}`, deadline: number, sleep: (ms: number) => Promise<void>): Promise<AnchorStep> {
  const s = a.settings;
  const out: AnchorStep = { confirmed: 0, batched: 0 };
  const done = async (id: string) => {
    const row = await load(a.db, id);
    if (row?.status === 'done') out.confirmed += row.count;
  };

  const inflight = await a.db
    .prepare(`SELECT id FROM anchors WHERE chain_id = ? AND status IN ('signed', 'sent') ORDER BY created_at LIMIT 1`)
    .bind(s.chainId)
    .first<{ id: string }>();
  if (inflight) {
    if (!(await follow(a, inflight.id, wallet, deadline, sleep))) return out;
    await done(inflight.id);
  }

  // A new batch at most every interval, and only when there is something to anchor.
  const last = await a.db.prepare(`SELECT MAX(created_at) AS at FROM anchors WHERE chain_id = ?`).bind(s.chainId).first<{ at: number | null }>();
  if (last?.at != null && a.now() - last.at < s.intervalMs) return out;
  const items = await pendingItems(a.db, s.batchMax);
  if (items.length === 0) return out;
  if ((await a.chain.nativeBalance(wallet)) < MIN_GAS_WEI) return { ...out, error: '上鏈錢包的手續費（BNB）不夠，補足後會自動繼續' };

  const next = await a.db
    .prepare(`SELECT COALESCE(MAX(first_seq + count), 0) AS seq FROM anchors WHERE chain_id = ? AND status <> 'failed'`)
    .bind(s.chainId)
    .first<{ seq: number }>();
  const firstSeq = next?.seq ?? 0;
  const root = merkleRoot(items.map((i) => i.leaf));
  const nonce = await a.chain.nonce(wallet);
  const signed = await a.chain.signAnchor(root, items.length, firstSeq, nonce);
  const now = a.now();
  const id = newId(now);
  const rows = JSON.stringify(items.map((i) => [i.kind, i.ref, i.leaf]));
  try {
    await a.db.batch([
      abortIf(a.db, `EXISTS (SELECT 1 FROM anchors WHERE chain_id = ? AND status IN ('signed', 'sent'))`, s.chainId),
      a.db
        .prepare(
          `INSERT INTO anchors (id, chain_id, contract, first_seq, count, root, status, nonce, raw_tx, tx_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'signed', ?, ?, ?, ?, ?)`,
        )
        .bind(id, s.chainId, s.contract, firstSeq, items.length, root, nonce, signed.raw, signed.hash, now, now),
      // One statement for the whole batch (D1 limits bound parameters, not their size).
      a.db
        .prepare(
          `INSERT INTO anchor_items (anchor_id, idx, kind, ref, leaf)
           SELECT ?, CAST(key AS INTEGER), json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?)`,
        )
        .bind(id, rows),
      a.db.prepare(`UPDATE plays SET anchor_id = ? WHERE id IN (SELECT ref FROM anchor_items WHERE anchor_id = ? AND kind = 'round') AND anchor_id IS NULL`).bind(id, id),
      a.db.prepare(`UPDATE seeds SET anchor_id = ? WHERE id IN (SELECT ref FROM anchor_items WHERE anchor_id = ? AND kind = 'seed') AND anchor_id IS NULL`).bind(id, id),
    ]);
  } catch (e) {
    // Another batch got in first, or one of these records is already in a live batch: nothing was stored or sent.
    if (batchFailure(e) === 'guard' || /UNIQUE/i.test(String(e))) return out;
    throw e;
  }
  out.batched = items.length;
  if (await follow(a, id, wallet, deadline, sleep)) await done(id);
  return out;
}

export interface AnchorRun extends AnchorStep {
  ran: boolean;
}

export async function runAnchorJobs(
  env: Env & { ANCHOR_KEY?: string },
  deps: { now(): number; sleep(ms: number): Promise<void>; chain(settings: AnchorSettings, key?: string): AnchorChain },
): Promise<AnchorRun> {
  const settings = anchorSettings(env);
  if (!settings) return { ran: false, confirmed: 0, batched: 0 };
  const chain = deps.chain(settings, env.ANCHOR_KEY);
  const wallet = chain.address();
  if (!wallet) return { ran: false, confirmed: 0, batched: 0, error: 'ANCHOR_KEY is not set' };
  const holder = crypto.randomUUID();
  const start = deps.now();
  if (!(await acquire(env.DB, holder, start))) return { ran: false, confirmed: 0, batched: 0 };
  try {
    return { ran: true, ...(await processAnchors({ db: env.DB, settings, chain, now: deps.now }, wallet, start + RUN_MS, deps.sleep)) };
  } catch (e) {
    return { ran: true, confirmed: 0, batched: 0, error: String(e).slice(0, 300) };
  } finally {
    await release(env.DB, holder);
  }
}
