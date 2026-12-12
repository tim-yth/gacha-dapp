// Operator view of the money (GET /api/admin/money): what needs a decision, what is
// being paid, deposits nobody could be credited for, and the wallets' balances.
import { formatUnits, getAddress, isAddress } from 'viem';
import { usdt } from '../util';
import type { MoneyCtx } from './deposits';
import type { WithdrawalRow } from './withdrawals';

interface AdminWithdrawal {
  id: string;
  accountId: string;
  token: string;
  amount: number;
  toAddress: string;
  status: string;
  reason: string | null;
  txHash: string | null;
  createdAt: number;
}

function adminWithdrawal(w: WithdrawalRow): AdminWithdrawal {
  return {
    id: w.id,
    accountId: w.account_id,
    token: w.token,
    amount: usdt(w.amount_cents),
    toAddress: w.to_address,
    status: w.status,
    reason: w.reason,
    txHash: w.tx_hash,
    createdAt: w.created_at,
  };
}

/** BNB and every money token held by `owner` (formatUnits strings); `error` when the chain can't be read. */
export async function balances(m: MoneyCtx, owner: `0x${string}`): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    out.BNB = formatUnits(await m.chain.nativeBalance(owner), 18);
    for (const t of m.settings.tokens) out[t.symbol] = formatUnits(await m.chain.tokenBalance(t.address, owner), t.decimals);
  } catch (e) {
    out.error = e instanceof Error ? e.message.slice(0, 160) : 'unavailable';
  }
  return out;
}

export async function moneyReport(m: MoneyCtx, hotAddress?: string) {
  const db = m.db;
  const [waiting, inflight, recent, unmatched, totals] = await db.batch([
    db.prepare(`SELECT * FROM withdrawals WHERE status IN ('review', 'queued') ORDER BY created_at LIMIT 100`),
    db.prepare(`SELECT * FROM withdrawals WHERE status IN ('signed', 'sent') ORDER BY nonce`),
    db.prepare(`SELECT * FROM withdrawals WHERE status IN ('done', 'failed', 'rejected', 'cancelled') ORDER BY updated_at DESC LIMIT 30`),
    db.prepare(
      `SELECT id, token, from_address, tx_hash, amount_cents, created_at FROM deposits WHERE status = 'unmatched' ORDER BY created_at DESC LIMIT 50`,
    ),
    db.prepare(
      `SELECT
         (SELECT COALESCE(SUM(amount_cents), 0) FROM deposits WHERE status = 'credited') AS deposited,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE status = 'done') AS withdrawn,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE status IN ('review', 'queued', 'signed', 'sent')) AS owed,
         (SELECT COALESCE(SUM(balance_cents), 0) FROM accounts WHERE kind IN ('wallet', 'google')) AS walletBalances`,
    ),
  ]);
  const t = totals.results[0] as { deposited: number; withdrawn: number; owed: number; walletBalances: number };
  const hot = hotAddress && isAddress(hotAddress) ? getAddress(hotAddress) : null;
  return {
    ok: true as const,
    chain: { id: m.settings.chainId, name: m.settings.chainName, explorer: m.settings.explorer },
    totals: {
      /** Credited deposits, paid withdrawals, withdrawals not paid yet, and what wallet and Google accounts hold now (USDT). */
      deposited: usdt(t.deposited),
      withdrawn: usdt(t.withdrawn),
      owed: usdt(t.owed),
      walletBalances: usdt(t.walletBalances),
    },
    wallets: {
      deposit: { address: m.settings.depositAddress, balances: await balances(m, m.settings.depositAddress) },
      hot: hot ? { address: hot, balances: await balances(m, hot) } : null,
    },
    waiting: (waiting.results as WithdrawalRow[]).map(adminWithdrawal),
    inflight: (inflight.results as WithdrawalRow[]).map(adminWithdrawal),
    recent: (recent.results as WithdrawalRow[]).map(adminWithdrawal),
    unmatchedDeposits: (unmatched.results as { id: string; token: string; from_address: string; tx_hash: string; amount_cents: number; created_at: number }[]).map(
      (d) => ({ id: d.id, token: d.token, from: d.from_address, txHash: d.tx_hash, amount: usdt(d.amount_cents), createdAt: d.created_at }),
    ),
  };
}
