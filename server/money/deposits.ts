// Deposits: token transfers from a player's wallet to the deposit address.
//
// A transfer is credited once (UNIQUE chain_id + tx_hash + log_index, guarded in the same
// D1 batch as the balance change) and only to the wallet account whose address sent it —
// whoever reports a transaction, the money follows the on-chain sender. Two ways in:
//   - the app reports the hash right after the wallet broadcasts it (reportDeposit), and
//     the report is re-checked until it has enough confirmations;
//   - the money cron worker scans Transfer logs to the deposit address (scanDeposits), so
//     a deposit nobody reported (page closed, sent from another app) still arrives.
import { getAddress } from 'viem';
import type { Hex } from 'viem';
import type { DepositDTO, PendingDepositDTO } from '../../shared/api-types';
import { abortIf, batchFailure, ledgerInsert } from '../db';
import { newId, usdt } from '../util';
import type { ChainClient, TransferLog } from './chain';
import type { MoneySettings } from './config';
import { moneyAllowed, rawToCents, tokenByAddress } from './config';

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

export interface DepositRow {
  id: string;
  account_id: string | null;
  token: string;
  amount_cents: number;
  tx_hash: string;
  status: 'credited' | 'unmatched';
  created_at: number;
}

export function depositDto(r: DepositRow): DepositDTO {
  return { id: r.id, token: r.token, amount: usdt(r.amount_cents), txHash: r.tx_hash, status: r.status, createdAt: r.created_at };
}

export function isTxHash(x: unknown): x is Hex {
  return typeof x === 'string' && /^0x[0-9a-fA-F]{64}$/.test(x);
}

/** Record one Transfer log. Credits the sender's wallet account when it may use money;
 *  otherwise keeps it as unmatched for the operator. Returns the row when it was credited now. */
export async function recordTransfer(m: MoneyCtx, t: TransferLog): Promise<DepositRow | null> {
  const s = m.settings;
  const token = tokenByAddress(s, t.token);
  if (!token || t.to.toLowerCase() !== s.depositAddress.toLowerCase()) return null;
  const cents = rawToCents(t.value, token.decimals);
  const from = getAddress(t.from);
  const account = await m.db
    .prepare(`SELECT id, address FROM accounts WHERE kind = 'wallet' AND address = ?`)
    .bind(from)
    .first<{ id: string; address: string }>();
  const credit = !!account && moneyAllowed(s, account.address) && cents >= 1;
  const now = m.now();
  const row: DepositRow = {
    id: newId(now),
    account_id: account?.id ?? null,
    token: token.symbol,
    amount_cents: Math.max(0, cents),
    tx_hash: t.txHash.toLowerCase(),
    status: credit ? 'credited' : 'unmatched',
    created_at: now,
  };
  const insert = m.db
    .prepare(
      `INSERT ${credit ? '' : 'OR IGNORE '}INTO deposits (id, account_id, chain_id, token, token_address, from_address, tx_hash, log_index,
         block_number, amount_raw, amount_cents, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(row.id, row.account_id, s.chainId, token.symbol, token.address, from, row.tx_hash, t.logIndex, t.blockNumber, t.value.toString(), row.amount_cents, row.status, now);
  if (!credit || !account) {
    await insert.run();
    return null;
  }
  try {
    await m.db.batch([
      abortIf(m.db, `EXISTS (SELECT 1 FROM deposits WHERE chain_id = ? AND tx_hash = ? AND log_index = ?)`, s.chainId, row.tx_hash, t.logIndex),
      insert,
      m.db.prepare(`UPDATE accounts SET balance_cents = balance_cents + ? WHERE id = ?`).bind(cents, account.id),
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
      `SELECT id, account_id, token, amount_cents, tx_hash, status, created_at FROM deposits
       WHERE chain_id = ? AND tx_hash = ? AND account_id = ? AND status = 'credited' ORDER BY log_index`,
    )
    .bind(s.chainId, hash, accountId)
    .all<DepositRow>();
  return { status, credited: results.map(depositDto) };
}

/** Re-check reported deposits that are still pending (one account from the API, or everyone from the cron). */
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

/** Scan confirmed blocks for transfers to the deposit address (cron). The first run starts at the current block. */
export async function scanDeposits(m: MoneyCtx): Promise<number> {
  const s = m.settings;
  const safe = (await m.chain.blockNumber()) - s.confirmations + 1;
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

export async function listDeposits(m: MoneyCtx, accountId: string): Promise<{ deposits: DepositDTO[]; pending: PendingDepositDTO[] }> {
  const [deposits, pending] = await m.db.batch([
    m.db
      .prepare(`SELECT id, account_id, token, amount_cents, tx_hash, status, created_at FROM deposits WHERE account_id = ? ORDER BY created_at DESC LIMIT 20`)
      .bind(accountId),
    m.db
      .prepare(
        `SELECT tx_hash, status, created_at FROM deposit_reports WHERE account_id = ? AND chain_id = ? AND status IN ('pending', 'failed')
         AND created_at > ? ORDER BY created_at DESC LIMIT 10`,
      )
      .bind(accountId, m.settings.chainId, m.now() - 24 * 3_600_000),
  ]);
  return {
    deposits: (deposits.results as DepositRow[]).map(depositDto),
    pending: (pending.results as { tx_hash: string; status: 'pending' | 'failed'; created_at: number }[]).map((r) => ({
      txHash: r.tx_hash,
      status: r.status,
      createdAt: r.created_at,
    })),
  };
}
