// Sweeping per-account deposit addresses (docs/money/README.md → 每人專屬儲值地址與歸集).
// Money a player sends to their own deposit address is credited by deposits.ts as soon as it is
// confirmed, but stays in that address. The money cron worker (worker/money-cron.ts, own lease)
// moves it to the withdrawal wallet: the sweeper wallet (secret SWEEP_KEY, owner of
// StarBoxDepositFactory) calls factory.sweep(salts, tokens) for up to 20 addresses at a time.
//
// Only addresses that hold something are swept (balanceOf on chain). A sweep is signed and
// stored (raw_tx, nonce) before it is broadcast, so a retry only re-sends the same transaction;
// only one sweep is in flight at a time, and a new one is signed only when none is. Each
// deposit is taken by one sweep (deposits.sweep_id) and marked swept once that sweep is
// confirmed; a sweep that fails releases its deposits for a later one. The contract always
// moves an address's whole balance, so even a repeated sweep could never move money twice.
// The lease is taken only when there is something to do (sweepWork), so an idle network writes nothing.
import type { Hex } from 'viem';
import { getAddress } from 'viem';
import { depositSalt } from '../../shared/deposit-address';
import { abortIf, batchFailure } from '../db';
import { newId } from '../util';
import type { MoneySettings } from './config';
import { moneySettings, personalAddressFor, tokenByAddress } from './config';
import type { Env } from '../env';
import type { SweepChain, SweptLog } from './sweep-chain';

export type SweepStatus = 'signed' | 'sent' | 'done' | 'failed';

export interface SweepRow {
  id: string;
  chain_id: number;
  factory: `0x${string}`;
  items: string;
  tokens: string;
  expected: string;
  moved: string | null;
  status: SweepStatus;
  reason: string | null;
  nonce: number;
  raw_tx: Hex;
  tx_hash: Hex;
  fee_wei: string;
  attempts: number;
  block_number: number | null;
  created_at: number;
  updated_at: number;
  sent_at: number | null;
  done_at: number | null;
}

export interface SweepItem {
  account: string;
  address: `0x${string}`;
  salt: Hex;
}

export interface SweepAmount {
  address: `0x${string}`;
  token: `0x${string}`;
  /** Token base units (decimal string). */
  raw: string;
}

/** What the sweeper's low_gas state holds (sweep_state, one per network; read by server/notify/jobs.ts). */
export interface SweeperLowGas {
  address: `0x${string}`;
  /** Native coin (BNB, POL, ETH) the sweeper has and needs for the next sweep, in wei (decimal strings; need '0' = unknown). */
  have: string;
  need: string;
  /** Deposit addresses waiting to be swept. */
  waiting: number;
}

export interface SweepCtx {
  db: D1Database;
  settings: MoneySettings;
  chain: SweepChain;
  now(): number;
}

/** Most deposit addresses in one sweep transaction (gas grows with each one). */
export const MAX_SWEEP_ADDRESSES = 20;
/** Credited deposits looked at per run. */
const SCAN_LIMIT = 1_000;
/** Re-send a broadcast transaction that hasn't been mined after this long. */
const REBROADCAST_MS = 60_000;
/** Note on the row that a transaction still isn't mined after this long. */
const STUCK_MS = 15 * 60_000;
/** A nonce the sweeper has moved past for this long means this transaction is dead. */
const NONCE_GONE_MS = 3 * 60_000;
const POLL_MS = 4_000;

function errorText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 160);
}

async function loadSweep(db: D1Database, id: string): Promise<SweepRow | null> {
  return db.prepare(`SELECT * FROM sweeps WHERE id = ?`).bind(id).first<SweepRow>();
}

/** Note why a sweep waits. Doesn't touch updated_at, which times how long it has been in flight. */
async function setReason(c: SweepCtx, id: string, reason: string): Promise<void> {
  await c.db.prepare(`UPDATE sweeps SET reason = ? WHERE id = ?`).bind(reason, id).run();
}

/** Credited deposits to the shared deposit address have nothing to sweep (it is the withdrawal wallet).
 *  An UPDATE that matches nothing writes nothing. */
async function settleShared(c: SweepCtx): Promise<void> {
  const now = c.now();
  await c.db
    .prepare(`UPDATE deposits SET swept_at = ? WHERE chain_id = ? AND status = 'credited' AND swept_at IS NULL AND sweep_id IS NULL AND to_address IS NULL`)
    .bind(now, c.settings.chainId)
    .run();
}

interface Pending {
  id: string;
  account_id: string;
  to_address: string;
  token_address: string;
}

interface Batch {
  items: SweepItem[];
  tokens: `0x${string}`[];
  expected: SweepAmount[];
  depositIds: string[];
  /** Addresses with money still waiting after this batch (for the low-gas message). */
  waiting: number;
}

/** The next batch: up to MAX_SWEEP_ADDRESSES deposit addresses that hold one of their credited,
 *  unswept tokens. Deposits whose address turns out empty (an earlier sweep already moved the
 *  money) are marked swept without a sweep. null when there is nothing to sweep. */
async function nextBatch(c: SweepCtx): Promise<Batch | null> {
  const s = c.settings;
  const { results } = await c.db
    .prepare(
      `SELECT id, account_id, to_address, token_address FROM deposits
       WHERE chain_id = ? AND status = 'credited' AND swept_at IS NULL AND sweep_id IS NULL
         AND to_address IS NOT NULL AND account_id IS NOT NULL
       ORDER BY created_at LIMIT ?`,
    )
    .bind(s.chainId, SCAN_LIMIT)
    .all<Pending>();
  // Group by address, then token. Only addresses of this network's factory can be swept by it.
  const byAddress = new Map<`0x${string}`, { account: string; tokens: Map<`0x${string}`, string[]> }>();
  for (const d of results) {
    const address = getAddress(d.to_address);
    if (personalAddressFor(s, d.account_id) !== address) continue;
    const token = tokenByAddress(s, d.token_address);
    if (!token) continue;
    const entry = byAddress.get(address) ?? { account: d.account_id, tokens: new Map() };
    entry.tokens.set(token.address, [...(entry.tokens.get(token.address) ?? []), d.id]);
    byAddress.set(address, entry);
  }
  const batch: Batch = { items: [], tokens: [], expected: [], depositIds: [], waiting: 0 };
  const empty: string[] = [];
  for (const [address, entry] of byAddress) {
    if (batch.items.length >= MAX_SWEEP_ADDRESSES) {
      batch.waiting++;
      continue;
    }
    let holds = false;
    for (const [token, ids] of entry.tokens) {
      const raw = await c.chain.tokenBalance(token, address);
      if (raw === 0n) {
        empty.push(...ids);
        continue;
      }
      holds = true;
      batch.expected.push({ address, token, raw: raw.toString() });
      batch.depositIds.push(...ids);
      if (!batch.tokens.includes(token)) batch.tokens.push(token);
    }
    if (holds) batch.items.push({ account: entry.account, address, salt: depositSalt(entry.account) });
  }
  if (empty.length) {
    const now = c.now();
    for (let i = 0; i < empty.length; i += 50) {
      const part = empty.slice(i, i + 50);
      await c.db
        .prepare(`UPDATE deposits SET swept_at = ? WHERE id IN (${part.map(() => '?').join(', ')}) AND swept_at IS NULL AND sweep_id IS NULL`)
        .bind(now, ...part)
        .run();
    }
  }
  if (batch.items.length) batch.waiting += batch.items.length;
  return batch.items.length ? batch : null;
}

/** sweep_state key of a network's low-gas note (the main network keeps the key it had before there were more). */
function lowGasKey(s: MoneySettings): string {
  return s.main ? 'low_gas' : `low_gas:${s.chainId}`;
}

/** Note (for the owner's Telegram message) that the sweeper can't pay the fee. Written only when it changed:
 *  while the sweeper waits for its coin, every run (every minute) finds the same. */
async function setLowGas(c: SweepCtx, v: SweeperLowGas): Promise<void> {
  await c.db
    .prepare(
      `INSERT INTO sweep_state (key, value, at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE sweep_state.value <> excluded.value`,
    )
    .bind(lowGasKey(c.settings), JSON.stringify(v), c.now())
    .run();
}

async function clearLowGas(c: SweepCtx): Promise<void> {
  await c.db.prepare(`DELETE FROM sweep_state WHERE key = ?`).bind(lowGasKey(c.settings)).run();
}

/** The sweeper stopped on this network for lack of its native coin for fees (null = it is fine). */
export async function sweeperLowGas(db: D1Database, s: MoneySettings): Promise<(SweeperLowGas & { at: number }) | null> {
  const r = await db.prepare(`SELECT value, at FROM sweep_state WHERE key = ?`).bind(lowGasKey(s)).first<{ value: string; at: number }>();
  return r ? { ...(JSON.parse(r.value) as SweeperLowGas), at: r.at } : null;
}

/** UPDATE … WHERE id IN (…) in parts (D1 allows 100 bound values per statement). */
function inParts(db: D1Database, sql: (marks: string) => string, before: unknown[], ids: string[]): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    out.push(db.prepare(sql(part.map(() => '?').join(', '))).bind(...before, ...part));
  }
  return out;
}

/** Mark an in-flight sweep failed and release its deposits for a later sweep. False if it had moved on. */
async function failSweep(c: SweepCtx, w: SweepRow, reason: string): Promise<boolean> {
  const now = c.now();
  try {
    await c.db.batch([
      abortIf(c.db, `NOT EXISTS (SELECT 1 FROM sweeps WHERE id = ? AND status IN ('signed', 'sent'))`, w.id),
      c.db.prepare(`UPDATE sweeps SET status = 'failed', reason = ?, updated_at = ?, done_at = ? WHERE id = ?`).bind(reason, now, now, w.id),
      c.db.prepare(`UPDATE deposits SET sweep_id = NULL WHERE sweep_id = ? AND swept_at IS NULL`).bind(w.id),
    ]);
    return true;
  } catch (e) {
    if (batchFailure(e) === 'guard') return false;
    throw e;
  }
}

/** Mark a confirmed sweep done: its deposits, and any other credited deposit to an address and
 *  token it emptied that arrived by its block, are swept. */
async function finishSweep(c: SweepCtx, w: SweepRow, blockNumber: number, swept: SweptLog[]): Promise<boolean> {
  const now = c.now();
  const moved: SweepAmount[] = swept.map((l) => ({ address: l.depositAddress, token: l.token, raw: l.amount.toString() }));
  const extra = moved.map((m) =>
    c.db
      .prepare(
        `UPDATE deposits SET sweep_id = ?, swept_at = ? WHERE chain_id = ? AND status = 'credited' AND swept_at IS NULL AND sweep_id IS NULL
           AND to_address = ? AND token_address = ? AND block_number <= ?`,
      )
      .bind(w.id, now, w.chain_id, m.address, m.token, blockNumber),
  );
  try {
    await c.db.batch([
      abortIf(c.db, `NOT EXISTS (SELECT 1 FROM sweeps WHERE id = ? AND status IN ('signed', 'sent'))`, w.id),
      c.db
        .prepare(`UPDATE sweeps SET status = 'done', moved = ?, block_number = ?, reason = NULL, updated_at = ?, done_at = ? WHERE id = ?`)
        .bind(JSON.stringify(moved), blockNumber, now, now, w.id),
      c.db.prepare(`UPDATE deposits SET swept_at = ? WHERE sweep_id = ? AND swept_at IS NULL`).bind(now, w.id),
      ...extra,
    ]);
    return true;
  } catch (e) {
    if (batchFailure(e) === 'guard') return false;
    throw e;
  }
}

/** Follow an in-flight sweep. True once it is finished (done or failed). */
async function settleInFlight(c: SweepCtx, w: SweepRow, sweeper: `0x${string}`): Promise<boolean> {
  const now = c.now();
  const r = await c.chain.receipt(w.tx_hash, w.factory);
  if (r) {
    if (r.status === 'reverted') return failSweep(c, w, '鏈上交易沒有成功');
    if ((await c.chain.blockNumber()) - r.blockNumber + 1 < c.settings.confirmations) return false;
    await finishSweep(c, w, r.blockNumber, r.swept);
    return true;
  }
  // Not mined. If this transaction can never be mined (the sweeper used its nonce for something
  // else; on TRON, it expired): release its deposits. Only after a while, so a node a few blocks
  // behind another (public RPCs are load-balanced) can't fake this.
  const since = w.sent_at ?? w.updated_at;
  if (now - since > NONCE_GONE_MS && (await c.chain.superseded(sweeper, w.nonce, w.raw_tx)) && !(await c.chain.receipt(w.tx_hash, w.factory))) {
    return failSweep(c, w, '歸集交易沒有上鏈，會重新歸集');
  }
  if (w.status === 'signed' || (w.sent_at !== null && now - w.sent_at > REBROADCAST_MS)) {
    try {
      await c.chain.broadcast(w.raw_tx);
      await c.db
        .prepare(
          `UPDATE sweeps SET status = 'sent', sent_at = COALESCE(sent_at, ?), attempts = attempts + ?, updated_at = ?
           WHERE id = ? AND status IN ('signed', 'sent')`,
        )
        .bind(now, w.status === 'signed' ? 0 : 1, now, w.id)
        .run();
    } catch (e) {
      await setReason(c, w.id, `送出時出錯，會自動重試：${errorText(e)}`);
    }
  }
  if (now - since > STUCK_MS) await setReason(c, w.id, '交易很久沒有上鏈，請人工確認');
  return false;
}

/** Keep following an in-flight sweep until it is finished (its final row) or the run is out of time (null). */
async function follow(c: SweepCtx, id: string, sweeper: `0x${string}`, deadline: number, sleep: (ms: number) => Promise<void>): Promise<SweepRow | null> {
  for (;;) {
    const cur = (await loadSweep(c.db, id))!;
    if (cur.status === 'done' || cur.status === 'failed') return cur;
    if (await settleInFlight(c, cur, sweeper)) return loadSweep(c.db, id);
    if (c.now() + POLL_MS >= deadline) return null;
    await sleep(POLL_MS);
  }
}

/** Sign a sweep of `batch` and store it with its deposits taken. 'low_gas' when the sweeper can't pay the fee. */
async function signBatch(c: SweepCtx, factory: `0x${string}`, sweeper: `0x${string}`, batch: Batch): Promise<string | 'low_gas'> {
  const salts = batch.items.map((i) => i.salt);
  const have = await c.chain.nativeBalance(sweeper);
  let fee;
  try {
    fee = await c.chain.estimateSweep(factory, salts, batch.tokens);
  } catch (e) {
    if (!/insufficient funds/i.test(errorText(e))) throw e;
    await setLowGas(c, { address: sweeper, have: have.toString(), need: '0', waiting: batch.waiting });
    return 'low_gas';
  }
  const need = fee.gas * fee.gasPrice;
  if (have < need) {
    await setLowGas(c, { address: sweeper, have: have.toString(), need: need.toString(), waiting: batch.waiting });
    return 'low_gas';
  }
  const nonce = await c.chain.nonce(sweeper);
  const signed = await c.chain.signSweep(factory, salts, batch.tokens, nonce, fee);
  const now = c.now();
  const id = newId(now);
  await c.db.batch([
    // Never two in flight (the lease already keeps runs apart).
    abortIf(c.db, `EXISTS (SELECT 1 FROM sweeps WHERE chain_id = ? AND status IN ('signed', 'sent'))`, c.settings.chainId),
    c.db
      .prepare(
        `INSERT INTO sweeps (id, chain_id, factory, items, tokens, expected, status, nonce, raw_tx, tx_hash, fee_wei, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'signed', ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id, c.settings.chainId, factory, JSON.stringify(batch.items), JSON.stringify(batch.tokens), JSON.stringify(batch.expected),
        nonce, signed.raw, signed.hash, need.toString(), now, now,
      ),
    ...inParts(c.db, (marks) => `UPDATE deposits SET sweep_id = ? WHERE id IN (${marks}) AND sweep_id IS NULL AND swept_at IS NULL`, [id], batch.depositIds),
    c.db.prepare(`DELETE FROM sweep_state WHERE key = ?`).bind(lowGasKey(c.settings)),
  ]);
  return id;
}

export interface SweepResult {
  /** Sweeps confirmed in this run. */
  swept: number;
  /** The sweeper stopped: not enough of the native coin for the fee. */
  lowGas?: boolean;
}

/** On this network: follow the sweep in flight, then sweep batch after batch until `deadline` (ms). */
export async function processSweeps(c: SweepCtx, deadline: number, sleep: (ms: number) => Promise<void>): Promise<SweepResult> {
  const s = c.settings;
  const sweeper = c.chain.sweeperAddress();
  const out: SweepResult = { swept: 0 };
  if (!sweeper || !s.depositFactory || !s.depositForwarder) return out;
  await settleShared(c);

  const { results: inflight } = await c.db
    .prepare(`SELECT id FROM sweeps WHERE chain_id = ? AND status IN ('signed', 'sent') ORDER BY nonce, created_at`)
    .bind(s.chainId)
    .all<{ id: string }>();
  for (const { id } of inflight) {
    const w = await follow(c, id, sweeper, deadline, sleep);
    if (!w) return out;
    if (w.status === 'done') out.swept++;
  }

  while (c.now() < deadline) {
    const batch = await nextBatch(c);
    if (!batch) {
      await clearLowGas(c);
      break;
    }
    const id = await signBatch(c, s.depositFactory, sweeper, batch);
    if (id === 'low_gas') {
      out.lowGas = true;
      break;
    }
    const w = await follow(c, id, sweeper, deadline, sleep);
    if (!w) break; // still in flight; the next run goes on with it
    if (w.status === 'done') out.swept++;
    else break; // failed: its deposits are free again, but not retried in the same run
  }
  return out;
}

// ---------- cron (worker/money-cron.ts) ----------

/** Is there anything for a sweep run on this network to do? Only reads, so a network with nothing to sweep
 *  costs no D1 writes (the lease alone is two rows a run, every network every minute). Work is: a sweep in
 *  flight, a credited deposit to the shared address not marked yet (settleShared), the sweeper's low-gas
 *  note (cleared by a run that finds nothing to sweep), or a credited, unswept deposit to one of this
 *  network's personal addresses in a token it knows — exactly what nextBatch would pick up, so a deposit
 *  it would skip (another factory's address, a token taken out) doesn't take the lease every minute. */
export async function sweepWork(c: SweepCtx): Promise<boolean> {
  const s = c.settings;
  if (!c.chain.sweeperAddress() || !s.depositFactory || !s.depositForwarder) return false;
  const busy = await c.db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM sweeps WHERE chain_id = ? AND status IN ('signed', 'sent')) AS inflight,
         EXISTS (SELECT 1 FROM deposits WHERE chain_id = ? AND status = 'credited' AND swept_at IS NULL AND sweep_id IS NULL
           AND to_address IS NULL) AS shared,
         EXISTS (SELECT 1 FROM sweep_state WHERE key = ?) AS low_gas`,
    )
    .bind(s.chainId, s.chainId, lowGasKey(s))
    .first<{ inflight: number; shared: number; low_gas: number }>();
  if (busy && (busy.inflight || busy.shared || busy.low_gas)) return true;
  const { results } = await c.db
    .prepare(
      `SELECT account_id, to_address, token_address FROM deposits
       WHERE chain_id = ? AND status = 'credited' AND swept_at IS NULL AND sweep_id IS NULL
         AND to_address IS NOT NULL AND account_id IS NOT NULL
       ORDER BY created_at LIMIT ?`,
    )
    .bind(s.chainId, SCAN_LIMIT)
    .all<Pick<Pending, 'account_id' | 'to_address' | 'token_address'>>();
  return results.some((d) => personalAddressFor(s, d.account_id) === getAddress(d.to_address) && !!tokenByAddress(s, d.token_address));
}

/** One lease per network (the main network keeps the name it had before there were more), so a slow
 *  network never holds up the others and two runs never sweep the same network at once. */
function leaseOf(s: MoneySettings): string {
  return s.main ? 'sweep-cron' : `sweep-cron:${s.chainId}`;
}
/** A run stops starting new work after this long (the lease lasts a bit longer). */
const RUN_MS = 25_000;
const LEASE_MS = 90_000;

async function acquire(db: D1Database, lease: string, holder: string, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      `INSERT INTO leases (name, holder, until) VALUES (?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, until = excluded.until WHERE leases.until < ?`,
    )
    .bind(lease, holder, now + LEASE_MS, now)
    .run();
  return r.meta.changes === 1;
}

async function release(db: D1Database, lease: string, holder: string): Promise<void> {
  await db.prepare(`UPDATE leases SET until = 0 WHERE name = ? AND holder = ?`).bind(lease, holder).run();
}

export interface SweepRun extends SweepResult {
  ran: boolean;
  error?: string;
}

export interface SweepDeps {
  now(): number;
  sleep(ms: number): Promise<void>;
  /** Chain access for the sweeper (tests pass a fake chain). `sweepKey` only in the cron worker. */
  sweepChain(settings: MoneySettings, sweepKey?: string): SweepChain;
}

/** One network's cron run, under that network's lease — taken only when there is work (sweepWork).
 *  Never throws: a failure is in `error`. */
async function runNetwork(env: Env, settings: MoneySettings, sweepKey: string, deps: SweepDeps): Promise<SweepRun> {
  const holder = crypto.randomUUID();
  const lease = leaseOf(settings);
  const start = deps.now();
  let c: SweepCtx;
  try {
    c = { db: env.DB, settings, chain: deps.sweepChain(settings, sweepKey), now: deps.now };
    if (!(await sweepWork(c))) return { ran: true, swept: 0 };
    if (!(await acquire(env.DB, lease, holder, start))) return { ran: false, swept: 0 };
  } catch (e) {
    return { ran: false, swept: 0, error: `${settings.chainId}: ${errorText(e)}` };
  }
  try {
    return { ran: true, ...(await processSweeps(c, start + RUN_MS, deps.sleep)) };
  } catch (e) {
    return { ran: true, swept: 0, error: `${settings.chainId}: ${errorText(e)}` };
  } finally {
    await release(env.DB, lease, holder).catch(() => {});
  }
}

/** One cron run of the sweeper on every network that has a deposit factory and forwarder, side by side
 *  (needs MONEY=on and the secret SWEEP_KEY; on EVM networks the same sweeper key is the factory owner everywhere). */
export async function runSweepJobs(env: Env & { SWEEP_KEY?: string }, deps: SweepDeps, chainId?: number): Promise<SweepRun> {
  const settings = moneySettings(env);
  const key = env.SWEEP_KEY?.trim();
  const networks = settings?.networks.filter((n) => n.depositFactory && n.depositForwarder && (chainId === undefined || n.chainId === chainId)) ?? [];
  if (!key || networks.length === 0) return { ran: false, swept: 0 };
  const runs = await Promise.all(networks.map((n) => runNetwork(env, n, key, deps)));
  const errors = runs.map((r) => r.error).filter(Boolean);
  return {
    ran: runs.some((r) => r.ran),
    swept: runs.reduce((a, r) => a + r.swept, 0),
    ...(runs.some((r) => r.lowGas) ? { lowGas: true } : {}),
    ...(errors.length ? { error: errors.join(' · ') } : {}),
  };
}
