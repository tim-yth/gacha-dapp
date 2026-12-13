// Withdrawals: to a wallet account's own wallet, or to a saved withdrawal address that is
// usable by now (addresses.ts). Deposits must be staked DEPOSIT_ROLLOVER times first
// (accounts.wager_due_cents). The balance is taken when the request is made; the money cron
// worker pays queued withdrawals from the hot wallet, one at a time, and refunds the ones that fail.
//
// Paying never happens twice: a withdrawal is signed (nonce fixed) and the signed
// transaction stored before it is broadcast, so a retry only re-sends the same
// transaction. A new one is signed only when nothing is in flight.
import type { Hex } from 'viem';
import type { WithdrawalDTO, WithdrawalStatus } from '../../shared/api-types';
import { abortIf, batchFailure, ledgerInsert } from '../db';
import { fail, MSG } from '../errors';
import { newId, usdt } from '../util';
import { centsToRaw, moneyAllowed, networkSettings, retiredNetwork, showAddress, tokenByAddress, tokenBySymbol } from './config';
import type { MoneySettings } from './config';
import type { AccountRef } from './addresses';
import { withdrawTarget } from './addresses';
import type { MoneyCtx } from './deposits';
import { verifyNetwork } from './verify';

export interface WithdrawalRow {
  id: string;
  account_id: string;
  chain_id: number;
  token: string;
  token_address: `0x${string}`;
  to_address: `0x${string}`;
  amount_cents: number;
  amount_raw: string;
  status: WithdrawalStatus;
  reason: string | null;
  nonce: number | null;
  raw_tx: Hex | null;
  tx_hash: Hex | null;
  attempts: number;
  approved_at: number | null;
  created_at: number;
  updated_at: number;
  sent_at: number | null;
  done_at: number | null;
}

const DAY_MS = 24 * 3_600_000;
/** Re-send a broadcast transaction that hasn't been mined after this long. */
const REBROADCAST_MS = 60_000;
/** Tell the operator about a transaction that still isn't mined after this long. */
const STUCK_MS = 15 * 60_000;
/** A nonce the hot wallet has moved past for this long means this transaction is dead. */
const NONCE_GONE_MS = 3 * 60_000;
/** Each poll reads the receipt and the block number: every 4 s keeps a run's node calls well under limits. */
const POLL_MS = 4_000;

/** `s` (any network's settings) shows the address in its network's own form ("T…" on TRON). */
export function withdrawalDto(w: WithdrawalRow, s?: MoneySettings): WithdrawalDTO {
  const net = s ? (networkSettings(s, w.chain_id) ?? retiredNetwork(s, w.chain_id)) : null;
  return {
    id: w.id,
    chainId: w.chain_id,
    token: w.token,
    amount: usdt(w.amount_cents),
    toAddress: net ? showAddress(net, w.to_address) : w.to_address,
    status: w.status,
    txHash: w.status === 'sent' || w.status === 'done' || w.status === 'failed' ? w.tx_hash : null,
    createdAt: w.created_at,
    doneAt: w.done_at,
  };
}

async function loadWithdrawal(db: D1Database, id: string): Promise<WithdrawalRow | null> {
  return db.prepare(`SELECT * FROM withdrawals WHERE id = ?`).bind(id).first<WithdrawalRow>();
}

async function balanceOf(db: D1Database, accountId: string): Promise<number> {
  const r = await db.prepare(`SELECT balance_cents FROM accounts WHERE id = ?`).bind(accountId).first<{ balance_cents: number }>();
  return r?.balance_cents ?? 0;
}

/** Paid or being paid automatically in the last 24 h (ones waiting for review don't use up the automatic limit). */
async function dailyTotal(db: D1Database, accountId: string, now: number, exceptId?: string): Promise<number> {
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM withdrawals WHERE account_id = ? AND created_at > ?
       AND status IN ('queued', 'signed', 'sent', 'done') AND id <> ?`,
    )
    .bind(accountId, now - DAY_MS, exceptId ?? '')
    .first<{ total: number }>();
  return r?.total ?? 0;
}

export function parseAmountCents(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) fail(400, 'BAD_INPUT', '請輸入金額。');
  const cents = Math.round(raw * 100);
  if (Math.abs(raw * 100 - cents) > 1e-6) fail(400, 'BAD_INPUT', '金額最多到小數第 2 位。');
  return cents;
}

/** 123456 → 「1,234.56」 (same as rounds.ts). */
function money(cents: number): string {
  return (cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Still to stake before withdrawing (0 when DEPOSIT_ROLLOVER is off). */
export async function wagerDueCents(m: MoneyCtx, accountId: string): Promise<number> {
  if (!(m.settings.rollover > 0)) return 0;
  const r = await m.db.prepare(`SELECT wager_due_cents FROM accounts WHERE id = ?`).bind(accountId).first<{ wager_due_cents: number }>();
  return Math.max(0, r?.wager_due_cents ?? 0);
}

function failWagerDue(due: number): never {
  fail(400, 'LIMIT', '儲值的錢要先下注滿 {due} USDT 才能提領。', { wagerDue: usdt(due) }, { due: money(due) });
}

export async function requestWithdrawal(
  m: MoneyCtx, account: AccountRef, rawToken: unknown, rawAmount: unknown, rawTo?: unknown, hotAddress?: string | null,
): Promise<{ withdrawal: WithdrawalDTO; balanceCents: number }> {
  const s = m.settings;
  if (!moneyAllowed(s, account)) fail(403, 'FORBIDDEN', MSG.moneyAccount);
  const token = tokenBySymbol(s, rawToken);
  if (!token) fail(400, 'BAD_INPUT', '請選擇要提領的幣。');
  const cents = parseAmountCents(rawAmount);
  if (cents < s.minWithdrawCents) fail(400, 'LIMIT', '每次最少提領 {amount} USDT。', undefined, { amount: usdt(s.minWithdrawCents).toFixed(2) });
  const toAddress = await withdrawTarget(m, account, rawTo, hotAddress);
  const due = await wagerDueCents(m, account.id);
  if (due > 0) failWagerDue(due);
  const now = m.now();
  const daily = await dailyTotal(m.db, account.id, now);
  let status: WithdrawalStatus = 'queued';
  let reason: string | null = null;
  if (cents > s.autoWithdrawMaxCents) [status, reason] = ['review', '超過自動出款金額'];
  else if (daily + cents > s.dailyWithdrawMaxCents) [status, reason] = ['review', '超過每日自動出款額度'];
  const id = newId(now);
  const raw = centsToRaw(cents, token.decimals);
  try {
    // A deposit credited since the check above can't slip past the rollover (guard in the same batch).
    const guard = s.rollover > 0 ? [abortIf(m.db, `EXISTS (SELECT 1 FROM accounts WHERE id = ? AND wager_due_cents > 0)`, account.id)] : [];
    const results = await m.db.batch([
      ...guard,
      m.db.prepare(`UPDATE accounts SET balance_cents = balance_cents - ? WHERE id = ? RETURNING balance_cents`).bind(cents, account.id),
      m.db
        .prepare(
          `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, reason,
             created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, account.id, s.chainId, token.symbol, token.address, toAddress, cents, raw.toString(), status, reason, now, now),
      ledgerInsert(m.db, account.id, 'withdraw', -cents, id, now),
    ]);
    const balanceCents = (results[guard.length].results[0] as { balance_cents: number }).balance_cents;
    return { withdrawal: withdrawalDto((await loadWithdrawal(m.db, id))!, m.settings), balanceCents };
  } catch (e) {
    const why = batchFailure(e);
    if (why === 'funds') fail(402, 'INSUFFICIENT_FUNDS', '餘額不夠提領這個金額。');
    if (why === 'guard') failWagerDue(Math.max(1, await wagerDueCents(m, account.id)));
    throw e;
  }
}

/** Refund a withdrawal that is still in one of `from` (one batch: status change + balance + ledger). False if it had moved on. */
async function refund(m: MoneyCtx, w: WithdrawalRow, from: WithdrawalStatus[], to: 'failed' | 'rejected' | 'cancelled', reason: string | null): Promise<boolean> {
  const now = m.now();
  const marks = from.map(() => '?').join(', ');
  try {
    await m.db.batch([
      abortIf(m.db, `NOT EXISTS (SELECT 1 FROM withdrawals WHERE id = ? AND status IN (${marks}))`, w.id, ...from),
      m.db.prepare(`UPDATE withdrawals SET status = ?, reason = ?, updated_at = ?, done_at = ? WHERE id = ?`).bind(to, reason, now, now, w.id),
      m.db.prepare(`UPDATE accounts SET balance_cents = balance_cents + ? WHERE id = ?`).bind(w.amount_cents, w.account_id),
      ledgerInsert(m.db, w.account_id, 'withdraw_refund', w.amount_cents, w.id, now),
    ]);
    return true;
  } catch (e) {
    if (batchFailure(e) === 'guard') return false;
    throw e;
  }
}

/** The player cancels a withdrawal that hasn't started paying (review or queued). */
export async function cancelWithdrawal(m: MoneyCtx, accountId: string, id: string): Promise<{ withdrawal: WithdrawalDTO; balanceCents: number }> {
  const w = await loadWithdrawal(m.db, id);
  if (!w || w.account_id !== accountId) fail(404, 'NOT_FOUND', '找不到這筆提領。');
  if (!(await refund(m, w, ['review', 'queued'], 'cancelled', null))) fail(409, 'BAD_INPUT', '這筆提領已經開始出款，不能取消了。');
  return { withdrawal: withdrawalDto((await loadWithdrawal(m.db, id))!, m.settings), balanceCents: await balanceOf(m.db, accountId) };
}

export async function listWithdrawals(m: MoneyCtx, accountId: string): Promise<WithdrawalDTO[]> {
  const { results } = await m.db
    .prepare(`SELECT * FROM withdrawals WHERE account_id = ? ORDER BY created_at DESC LIMIT 20`)
    .bind(accountId)
    .all<WithdrawalRow>();
  return results.map((w) => withdrawalDto(w, m.settings));
}

// ---------- operator ----------

/** A withdrawal on a network that is no longer set up can never be paid (approving it would leave it
 *  queued forever); the operator rejects it instead, which refunds the player. */
export function networkGone(m: MoneyCtx, w: Pick<WithdrawalRow, 'chain_id'>): boolean {
  return !m.settings.networks.some((n) => n.chainId === w.chain_id);
}

export async function approveWithdrawal(m: MoneyCtx, id: string): Promise<boolean> {
  const now = m.now();
  const chains = m.settings.networks.map((n) => n.chainId);
  const r = await m.db
    .prepare(
      `UPDATE withdrawals SET status = 'queued', approved_at = ?, reason = NULL, updated_at = ?
       WHERE id = ? AND status = 'review' AND chain_id IN (${chains.map(() => '?').join(', ')})`,
    )
    .bind(now, now, id, ...chains)
    .run();
  return r.meta.changes === 1;
}

export async function rejectWithdrawal(m: MoneyCtx, id: string, reason: string | null): Promise<boolean> {
  const w = await loadWithdrawal(m.db, id);
  return !!w && refund(m, w, ['review', 'queued'], 'rejected', reason);
}

// ---------- paying (cron worker) ----------

/** Note why a withdrawal waits. Doesn't touch updated_at, which times how long it has been in flight. */
async function setReason(m: MoneyCtx, id: string, reason: string): Promise<void> {
  await m.db.prepare(`UPDATE withdrawals SET reason = ? WHERE id = ?`).bind(reason, id).run();
}

/** Follow an in-flight withdrawal. True once it is finished (done, or failed and refunded). */
async function settleInFlight(m: MoneyCtx, w: WithdrawalRow, hot: `0x${string}`): Promise<boolean> {
  const now = m.now();
  const r = await m.chain.receipt(w.tx_hash!);
  if (r) {
    if (r.status === 'reverted') return refund(m, w, ['signed', 'sent'], 'failed', '鏈上交易沒有成功');
    if ((await m.chain.blockNumber()) - r.blockNumber + 1 < m.settings.confirmations) return false;
    // Paid only if the transaction shows the transfer itself: a token that answers "false" without
    // reverting moves nothing. Then a person looks (rejecting refunds; approving pays again).
    const lower = (a: string) => a.toLowerCase();
    const paid = r.transfers.some(
      (t) => lower(t.token) === lower(w.token_address) && lower(t.from) === lower(hot) && lower(t.to) === lower(w.to_address) && t.value === BigInt(w.amount_raw),
    );
    if (!paid) {
      await m.db
        .prepare(`UPDATE withdrawals SET status = 'review', reason = ?, updated_at = ? WHERE id = ? AND status IN ('signed', 'sent')`)
        .bind('鏈上交易成功，但看不到這筆轉帳，請到區塊瀏覽器確認後再決定', now, w.id)
        .run();
      return true;
    }
    await m.db
      .prepare(`UPDATE withdrawals SET status = 'done', done_at = ?, updated_at = ?, reason = NULL WHERE id = ? AND status IN ('signed', 'sent')`)
      .bind(now, now, w.id)
      .run();
    return true;
  }
  // Not mined. If this transaction can never be mined any more (the hot wallet used its nonce for
  // something else; on TRON, it expired): refund it. Only after a while, so a node that is a few
  // blocks behind another (public RPCs are load-balanced) can't fake this.
  const since = w.sent_at ?? w.updated_at;
  if (now - since > NONCE_GONE_MS && (await m.chain.superseded(hot, w.nonce!, w.raw_tx!)) && !(await m.chain.receipt(w.tx_hash!))) {
    return refund(m, w, ['signed', 'sent'], 'failed', '出款沒有送出，已退回餘額');
  }
  if (w.status === 'signed' || (w.sent_at !== null && now - w.sent_at > REBROADCAST_MS)) {
    try {
      await m.chain.broadcast(w.raw_tx!);
      await m.db
        .prepare(`UPDATE withdrawals SET status = 'sent', sent_at = COALESCE(sent_at, ?), updated_at = ? WHERE id = ? AND status IN ('signed', 'sent')`)
        .bind(now, now, w.id)
        .run();
    } catch (e) {
      await setReason(m, w.id, `送出時出錯，會自動重試：${e instanceof Error ? e.message.slice(0, 120) : 'unknown'}`);
    }
  }
  if (now - since > STUCK_MS) await setReason(m, w.id, '交易很久沒有上鏈，請人工確認');
  return false;
}

/** Pay this network's queued withdrawals one at a time until `deadline` (ms). Returns how many were finished. */
export async function processWithdrawals(m: MoneyCtx, deadline: number, sleep: (ms: number) => Promise<void>): Promise<number> {
  const hot = m.chain.hotAddress();
  if (!hot) return 0;
  const s = m.settings;
  let finished = 0;

  // In flight first, in nonce order; nothing new is signed while one is unresolved.
  const { results: inflight } = await m.db
    .prepare(`SELECT * FROM withdrawals WHERE chain_id = ? AND status IN ('signed', 'sent') ORDER BY nonce, created_at`)
    .bind(s.chainId)
    .all<WithdrawalRow>();
  for (const w of inflight) {
    if (!(await follow(m, w.id, hot, deadline, sleep))) return finished;
    finished++;
  }

  while (m.now() < deadline) {
    const w = await m.db
      .prepare(`SELECT * FROM withdrawals WHERE chain_id = ? AND status = 'queued' ORDER BY created_at LIMIT 1`)
      .bind(s.chainId)
      .first<WithdrawalRow>();
    if (!w) break;
    const token = tokenByAddress(s, w.token_address);
    if (!token) {
      await m.db.prepare(`UPDATE withdrawals SET status = 'review', reason = ?, updated_at = ? WHERE id = ? AND status = 'queued'`).bind('這個幣已經不在出款清單', m.now(), w.id).run();
      continue;
    }
    // Nothing new is paid on a network whose settings don't match the chain (verify.ts).
    await verifyNetwork(m);
    // The amount was turned into base units when it was requested; if the token's decimals were
    // changed in the settings since, that number is wrong and a person has to look.
    if (BigInt(w.amount_raw) !== centsToRaw(w.amount_cents, token.decimals)) {
      await m.db
        .prepare(`UPDATE withdrawals SET status = 'review', reason = ?, updated_at = ? WHERE id = ? AND status = 'queued'`)
        .bind('金額和這個幣的小數位數對不上，請人工確認', m.now(), w.id)
        .run();
      continue;
    }
    if (w.approved_at === null) {
      // The limits again, now that every request before this one is counted.
      const over =
        w.amount_cents > s.autoWithdrawMaxCents ? '超過自動出款金額'
        : (await dailyTotal(m.db, w.account_id, m.now(), w.id)) + w.amount_cents > s.dailyWithdrawMaxCents ? '超過每日自動出款額度'
        : null;
      if (over) {
        await m.db.prepare(`UPDATE withdrawals SET status = 'review', reason = ?, updated_at = ? WHERE id = ? AND status = 'queued'`).bind(over, m.now(), w.id).run();
        continue;
      }
    }
    const value = BigInt(w.amount_raw);
    if ((await m.chain.tokenBalance(token.address, hot)) < value) {
      await setReason(m, w.id, '出款錢包的幣不夠，補足後會自動繼續');
      break;
    }
    // Keep enough of the network's own coin (BNB, POL, ETH) for the fee.
    if ((await m.chain.nativeBalance(hot)) < s.minGasWei) {
      await setReason(m, w.id, `出款錢包的手續費（${s.nativeSymbol}）不夠，補足後會自動繼續`);
      break;
    }
    const nonce = await m.chain.nonce(hot);
    const signed = await m.chain.signTransfer(token.address, w.to_address, value, nonce);
    const now = m.now();
    const claim = await m.db
      .prepare(
        `UPDATE withdrawals SET status = 'signed', nonce = ?, raw_tx = ?, tx_hash = ?, attempts = attempts + 1, reason = NULL, updated_at = ?
         WHERE id = ? AND status = 'queued'`,
      )
      .bind(nonce, signed.raw, signed.hash, now, w.id)
      .run();
    if (claim.meta.changes !== 1) continue; // cancelled or rejected meanwhile
    // Broadcast and wait for it, so the next withdrawal gets the next nonce.
    if (!(await follow(m, w.id, hot, deadline, sleep))) return finished;
    finished++;
  }
  return finished;
}

/** Keep following an in-flight withdrawal until it is finished (true) or the run is out of time (false). */
async function follow(m: MoneyCtx, id: string, hot: `0x${string}`, deadline: number, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  for (;;) {
    const cur = (await loadWithdrawal(m.db, id))!;
    if (await settleInFlight(m, cur, hot)) return true;
    if (m.now() + POLL_MS >= deadline) return false;
    await sleep(POLL_MS);
  }
}
