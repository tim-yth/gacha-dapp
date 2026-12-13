// Database reads shared by the cron notifications and the Telegram webhook.
import type { MoneySettings } from '../money/config';
import { knownChain } from '../money/report';
import type { WithdrawalRow } from '../money/withdrawals';
import type { Net, PlayerTotals } from './format';
import { netOfChain } from './format';

export function netOf(s: MoneySettings): Net {
  return {
    chainId: s.chainId,
    shortName: s.shortName,
    family: s.family,
    explorer: s.explorer,
    nativeSymbol: s.nativeSymbol,
    nativeDecimals: s.nativeDecimals,
    testnet: s.testTokens,
  };
}

/** The network of a row (its chain_id): one set up now, else a known one that was taken out again,
 *  else the main network. */
export function netById(main: MoneySettings, chainId: number): Net {
  const c = knownChain(main, chainId);
  return c ? netOfChain(c) : netOf(main);
}

export async function loadWithdrawal(db: D1Database, id: string): Promise<WithdrawalRow | null> {
  return db.prepare(`SELECT * FROM withdrawals WHERE id = ?`).bind(id).first<WithdrawalRow>();
}

/** A player's history in cents; `exceptId` (the withdrawal being shown) is left out of "other pending". */
export async function playerTotals(db: D1Database, accountId: string, exceptId: string): Promise<PlayerTotals> {
  const r = await db
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(amount_cents), 0) FROM deposits WHERE account_id = ? AND status = 'credited') AS deposited,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE account_id = ? AND status = 'done') AS withdrawn,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals
            WHERE account_id = ? AND status IN ('review', 'queued', 'signed', 'sent') AND id <> ?) AS pending,
         (SELECT COUNT(*) FROM withdrawals WHERE account_id = ? AND status IN ('review', 'queued', 'signed', 'sent') AND id <> ?) AS pendingCount,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM ledger WHERE account_id = ? AND kind IN ('bet', 'buyback')) AS playNet,
         (SELECT COUNT(*) FROM plays WHERE account_id = ?) AS rounds,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM ledger WHERE account_id = ? AND kind IN ('grant', 'faucet', 'adjust')) AS gifts,
         (SELECT COALESCE(SUM(balance_cents), 0) FROM accounts WHERE id = ?) AS balance,
         (SELECT COUNT(*) FROM accounts a JOIN withdrawals w ON w.id = ?
            WHERE a.id = ? AND a.kind = 'wallet' AND lower(a.address) = lower(w.to_address)) AS ownWallet`,
    )
    .bind(accountId, accountId, accountId, exceptId, accountId, exceptId, accountId, accountId, accountId, accountId, exceptId, accountId)
    .first<PlayerTotals>();
  return r ?? { deposited: 0, withdrawn: 0, pending: 0, pendingCount: 0, playNet: 0, rounds: 0, gifts: 0, balance: 0 };
}
