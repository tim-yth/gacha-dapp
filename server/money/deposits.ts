// Deposits: token transfers to the shared deposit address (from a player's wallet) or to an
// account's own deposit address (from anywhere, e.g. an exchange; addresses.ts).
//
// A transfer is credited once (UNIQUE chain_id + tx_hash + log_index, guarded in the same
// D1 batch as the balance change): to the owner of the personal address it was sent to, or
// for the shared address only to the wallet account whose address sent it — whoever reports
// a transaction, the money follows the chain. Two ways in:
//   - the app reports the hash right after the wallet broadcasts it (reportDeposit), and
//     the report is re-checked until it has enough confirmations;
//   - the money cron worker scans Transfer logs to the deposit addresses (scanDeposits), so
//     a deposit nobody reported (page closed, sent from another app) still arrives.
import { getAddress } from 'viem';
import type { Hex } from 'viem';
import type { DepositDTO, PendingDepositDTO } from '../../shared/api-types';
import { abortIf, batchFailure, ledgerInsert } from '../db';
import { newId, usdt } from '../util';
import type { ChainClient, TransferLog } from './chain';
import type { MoneySettings } from './config';
import { moneyAllowed, rawToCents, tokenByAddress } from './config';
import { verifyNetwork } from './verify';

/** What the money code runs with (an API request or the cron worker). */
export interface MoneyCtx {
  db: D1Database;
  settings: MoneySettings;
  chain: ChainClient;
  now(): number;
}

/** A reported transaction that never shows up is given up after this long. */
const REPORT_GIVE_UP_MS = 60 * 60_000;
/** Blocks per eth_getLogs call and calls per scan. */
const SCAN_CHUNK = 500;
const SCAN_CHUNKS_PER_RUN = 6;
/** Personal deposit addresses per eth_getLogs call (topic filter with that many values; TronGrid takes at most 100). */
const PERSONAL_BATCH: Record<MoneySettings['family'], number> = { evm: 200, tron: 100 };

export interface DepositRow {
  id: string;
  account_id: string | null;
  chain_id: number;
  token: string;
  amount_cents: number;
  tx_hash: string;
  status: 'credited' | 'unmatched';
  created_at: number;
}

export function depositDto(r: DepositRow): DepositDTO {
  return { id: r.id, chainId: r.chain_id, token: r.token, amount: usdt(r.amount_cents), txHash: r.tx_hash, status: r.status, createdAt: r.created_at };
}

export function isTxHash(x: unknown): x is Hex {
  return typeof x === 'string' && /^0x[0-9a-fA-F]{64}$/.test(x);
}

type Recipient = { id: string; kind: string; address: string | null; email: string | null };

/** Who a transfer is for: the owner of a personal deposit address (whoever sent it), or for the
 *  shared deposit address the wallet account that sent it. undefined = not a deposit at all. */
async function recipientOf(m: MoneyCtx, from: `0x${string}`, to: `0x${string}`): Promise<{ account: Recipient | null; personal: boolean } | undefined> {
  const s = m.settings;
  if (to.toLowerCase() === s.depositAddress.toLowerCase()) {
    // Money moved from a personal deposit address (the sweeper; on testnet the hot wallet is the
    // shared deposit address) was already credited when it arrived there.
    if (await m.db.prepare(`SELECT 1 AS x FROM deposit_addresses WHERE chain_id = ? AND address = ?`).bind(s.chainId, from).first()) return undefined;
    const account = await m.db
      .prepare(`SELECT id, kind, address, email FROM accounts WHERE kind = 'wallet' AND address = ?`)
      .bind(from)
      .first<Recipient>();
    return { account, personal: false };
  }
  const owner = await m.db
    .prepare(
      `SELECT a.id, a.kind, a.address, a.email FROM deposit_addresses d JOIN accounts a ON a.id = d.account_id
       WHERE d.chain_id = ? AND d.address = ?`,
    )
    .bind(s.chainId, to)
    .first<Recipient>();
  return owner ? { account: owner, personal: true } : undefined;
}

/** Record one Transfer log to the shared deposit address or a personal one. Credits the account
 *  (see recipientOf) when it may use money; otherwise keeps it as unmatched for the operator.
 *  A credit also adds amount × rollover to what must be staked before withdrawing.
 *  Returns the row when it was credited now. */
export async function recordTransfer(m: MoneyCtx, t: TransferLog): Promise<DepositRow | null> {
  const s = m.settings;
  const token = tokenByAddress(s, t.token);
  if (!token) return null;
  const from = getAddress(t.from);
  const to = getAddress(t.to);
  const who = await recipientOf(m, from, to);
  if (!who) return null;
  const { account, personal } = who;
  const cents = rawToCents(t.value, token.decimals);
  // Anyone can send small amounts to a personal address; below the minimum is kept for the operator.
  const credit = !!account && moneyAllowed(s, account) && cents >= (personal ? Math.max(1, s.minDepositCents) : 1);
  const now = m.now();
  const row: DepositRow = {
    id: newId(now),
    account_id: account?.id ?? null,
    chain_id: s.chainId,
    token: token.symbol,
    amount_cents: Math.max(0, cents),
    tx_hash: t.txHash.toLowerCase(),
    status: credit ? 'credited' : 'unmatched',
    created_at: now,
  };
  const insert = m.db
    .prepare(
      `INSERT ${credit ? '' : 'OR IGNORE '}INTO deposits (id, account_id, chain_id, token, token_address, from_address, to_address, tx_hash,
         log_index, block_number, amount_raw, amount_cents, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id, row.account_id, s.chainId, token.symbol, token.address, from, personal ? to : null, row.tx_hash, t.logIndex, t.blockNumber,
      t.value.toString(), row.amount_cents, row.status, now,
    );
  if (!credit || !account) {
    await insert.run();
    return null;
  }
  const due = Math.round(cents * s.rollover);
  try {
    await m.db.batch([
      abortIf(m.db, `EXISTS (SELECT 1 FROM deposits WHERE chain_id = ? AND tx_hash = ? AND log_index = ?)`, s.chainId, row.tx_hash, t.logIndex),
      insert,
      m.db.prepare(`UPDATE accounts SET balance_cents = balance_cents + ?, wager_due_cents = wager_due_cents + ? WHERE id = ?`).bind(cents, due, account.id),
      ledgerInsert(m.db, account.id, 'deposit', cents, row.id, now),
    ]);
  } catch (e) {
    if (batchFailure(e) === 'guard') return null; // already recorded
    throw e;
  }
  return row;
}

export type ReportStatus = 'pending' | 'done' | 'failed';

/** Check a reported transaction once; records its transfers when it has enough confirmations. */
export async function checkReport(m: MoneyCtx, txHash: Hex, createdAt: number): Promise<ReportStatus> {
  const s = m.settings;
  const now = m.now();
  const hash = txHash.toLowerCase();
  const r = await m.chain.receipt(hash as Hex);
  let status: ReportStatus = 'pending';
  if (!r) {
    if (now - createdAt > REPORT_GIVE_UP_MS) status = 'failed';
  } else if (r.status === 'reverted') {
    status = 'failed';
  } else if ((await m.chain.blockNumber()) - r.blockNumber + 1 >= s.confirmations) {
    await verifyNetwork(m);
    for (const t of r.transfers) await recordTransfer(m, t);
    status = 'done';
  }
  await m.db
    .prepare(`UPDATE deposit_reports SET status = ?, attempts = attempts + 1, checked_at = ? WHERE chain_id = ? AND tx_hash = ? AND status = 'pending'`)
    .bind(status, now, s.chainId, hash)
    .run();
  return status;
}

/** The app reports a deposit transaction; checked right away. */
export async function reportDeposit(m: MoneyCtx, accountId: string, txHash: Hex): Promise<{ status: ReportStatus; credited: DepositDTO[] }> {
  const s = m.settings;
  const hash = txHash.toLowerCase();
  const now = m.now();
  await m.db
    .prepare(`INSERT OR IGNORE INTO deposit_reports (chain_id, tx_hash, account_id, status, created_at) VALUES (?, ?, ?, 'pending', ?)`)
    .bind(s.chainId, hash, accountId, now)
    .run();
  const report = await m.db
    .prepare(`SELECT status, created_at FROM deposit_reports WHERE chain_id = ? AND tx_hash = ?`)
    .bind(s.chainId, hash)
    .first<{ status: ReportStatus; created_at: number }>();
  // A chain hiccup leaves the report pending; it is checked again on the next read and by the cron.
  const status =
    report && report.status !== 'pending'
      ? report.status
      : await checkReport(m, hash as Hex, report?.created_at ?? now).catch((e): ReportStatus => {
          console.error('[money] check report', e);
          return 'pending';
        });
  const { results } = await m.db
    .prepare(
      `SELECT id, account_id, chain_id, token, amount_cents, tx_hash, status, created_at FROM deposits
       WHERE chain_id = ? AND tx_hash = ? AND account_id = ? AND status = 'credited' ORDER BY log_index`,
    )
    .bind(s.chainId, hash, accountId)
    .all<DepositRow>();
  return { status, credited: results.map(depositDto) };
}

/** Re-check reported deposits on this network that are still pending (one account from the API, or everyone from the cron). */
export async function checkPendingReports(m: MoneyCtx, accountId?: string, limit = 5): Promise<void> {
  const { results } = await m.db
    .prepare(
      `SELECT tx_hash, created_at FROM deposit_reports WHERE chain_id = ? AND status = 'pending'${accountId ? ' AND account_id = ?' : ''}
       ORDER BY created_at LIMIT ?`,
    )
    .bind(...(accountId ? [m.settings.chainId, accountId, limit] : [m.settings.chainId, limit]))
    .all<{ tx_hash: Hex; created_at: number }>();
  for (const r of results) await checkReport(m, r.tx_hash, r.created_at);
}

/** Start the personal-address scan cursors if they don't exist yet (called when an address is first
 *  handed out, so a deposit made before the cron's next run is still found). */
export async function initPersonalCursors(m: MoneyCtx): Promise<void> {
  const s = m.settings;
  const keys = s.tokens.map((t) => [`personal-deposits:${s.chainId}:${t.address.toLowerCase()}`, `deposits:${s.chainId}:${t.address.toLowerCase()}`]);
  const { results } = await m.db
    .prepare(`SELECT key, block FROM chain_cursors WHERE key IN (${keys.flat().map(() => '?').join(', ')})`)
    .bind(...keys.flat())
    .all<{ key: string; block: number }>();
  const have = new Map(results.map((r) => [r.key, r.block]));
  const missing = keys.filter(([k]) => !have.has(k));
  if (missing.length === 0) return;
  const safe = (await m.chain.blockNumber()) - s.confirmations + 1;
  await m.db.batch(
    missing.map(([k, shared]) =>
      m.db.prepare(`INSERT OR IGNORE INTO chain_cursors (key, block) VALUES (?, ?)`).bind(k, Math.min(safe, have.get(shared) ?? safe)),
    ),
  );
}

/** Scan confirmed blocks for transfers to the shared deposit address and to every personal one (cron).
 *  Each has its own cursor per token; one failing doesn't stop the other (the first error is rethrown). */
export async function scanDeposits(m: MoneyCtx): Promise<number> {
  await verifyNetwork(m);
  const safe = (await m.chain.blockNumber()) - m.settings.confirmations + 1;
  let recorded = 0;
  let error: unknown = null;
  for (const scan of [scanShared, scanPersonal]) {
    try {
      recorded += await scan(m, safe);
    } catch (e) {
      error ??= e;
    }
  }
  if (error) throw error;
  return recorded;
}

/** Transfers to the shared deposit address. The first run starts at the current block. */
async function scanShared(m: MoneyCtx, safe: number): Promise<number> {
  const s = m.settings;
  let recorded = 0;
  for (const token of s.tokens) {
    const key = `deposits:${s.chainId}:${token.address.toLowerCase()}`;
    const cur = await m.db.prepare(`SELECT block FROM chain_cursors WHERE key = ?`).bind(key).first<{ block: number }>();
    if (!cur) {
      await m.db.prepare(`INSERT OR IGNORE INTO chain_cursors (key, block) VALUES (?, ?)`).bind(key, safe).run();
      continue;
    }
    let from = cur.block + 1;
    for (let i = 0; i < SCAN_CHUNKS_PER_RUN && from <= safe; i++) {
      const to = Math.min(safe, from + SCAN_CHUNK - 1);
      const logs = await m.chain.transfersTo(token.address, s.depositAddress, from, to);
      for (const t of logs) if (await recordTransfer(m, t)) recorded++;
      await m.db.prepare(`UPDATE chain_cursors SET block = ? WHERE key = ? AND block < ?`).bind(to, key, to).run();
      from = to + 1;
    }
  }
  return recorded;
}

/** Transfers to personal deposit addresses, up to PERSONAL_BATCH addresses per eth_getLogs call.
 *  The cursor starts where the shared scan is (or at the current block), so nothing sent to an
 *  address handed out before this first ran is skipped; reported transactions are checked anyway. */
async function scanPersonal(m: MoneyCtx, safe: number): Promise<number> {
  const s = m.settings;
  const { results } = await m.db
    .prepare(`SELECT address FROM deposit_addresses WHERE chain_id = ? ORDER BY created_at, address`)
    .bind(s.chainId)
    .all<{ address: `0x${string}` }>();
  const addresses = results.map((r) => r.address);
  let recorded = 0;
  for (const token of s.tokens) {
    const key = `personal-deposits:${s.chainId}:${token.address.toLowerCase()}`;
    const cur = await m.db.prepare(`SELECT block FROM chain_cursors WHERE key = ?`).bind(key).first<{ block: number }>();
    if (!cur) {
      const shared = await m.db
        .prepare(`SELECT block FROM chain_cursors WHERE key = ?`)
        .bind(`deposits:${s.chainId}:${token.address.toLowerCase()}`)
        .first<{ block: number }>();
      await m.db.prepare(`INSERT OR IGNORE INTO chain_cursors (key, block) VALUES (?, ?)`).bind(key, Math.min(safe, shared?.block ?? safe)).run();
      continue;
    }
    let from = cur.block + 1;
    for (let i = 0; i < SCAN_CHUNKS_PER_RUN && from <= safe; i++) {
      const to = Math.min(safe, from + SCAN_CHUNK - 1);
      const batch = PERSONAL_BATCH[s.family];
      for (let b = 0; b < addresses.length; b += batch) {
        const logs = await m.chain.transfersToAny(token.address, addresses.slice(b, b + batch), from, to);
        for (const t of logs) if (await recordTransfer(m, t)) recorded++;
      }
      await m.db.prepare(`UPDATE chain_cursors SET block = ? WHERE key = ? AND block < ?`).bind(to, key, to).run();
      from = to + 1;
    }
  }
  return recorded;
}

/** The account's deposits and reported transactions still being checked, on every network. */
export async function listDeposits(m: MoneyCtx, accountId: string): Promise<{ deposits: DepositDTO[]; pending: PendingDepositDTO[] }> {
  const [deposits, pending] = await m.db.batch([
    m.db
      .prepare(
        `SELECT id, account_id, chain_id, token, amount_cents, tx_hash, status, created_at FROM deposits WHERE account_id = ?
         ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(accountId),
    m.db
      .prepare(
        `SELECT chain_id, tx_hash, status, created_at FROM deposit_reports WHERE account_id = ? AND status IN ('pending', 'failed')
         AND created_at > ? ORDER BY created_at DESC LIMIT 10`,
      )
      .bind(accountId, m.now() - 24 * 3_600_000),
  ]);
  return {
    deposits: (deposits.results as DepositRow[]).map(depositDto),
    pending: (pending.results as { chain_id: number; tx_hash: string; status: 'pending' | 'failed'; created_at: number }[]).map((r) => ({
      chainId: r.chain_id,
      txHash: r.tx_hash,
      status: r.status,
      createdAt: r.created_at,
    })),
  };
}

/** Networks on which this account has reported transactions still being checked. */
export async function pendingReportChains(db: D1Database, accountId: string): Promise<number[]> {
  const { results } = await db
    .prepare(`SELECT DISTINCT chain_id FROM deposit_reports WHERE account_id = ? AND status = 'pending'`)
    .bind(accountId)
    .all<{ chain_id: number }>();
  return results.map((r) => r.chain_id);
}
