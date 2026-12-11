// The money cron worker's job (worker/money-cron.ts, every minute): re-check reported
// deposits, scan for unreported ones, pay queued withdrawals. A D1 lease keeps runs from
// overlapping, so withdrawals are never paid by two runs at once.
import type { Deps, Env } from '../env';
import { moneySettings } from './config';
import type { MoneyCtx } from './deposits';
import { checkPendingReports, scanDeposits } from './deposits';
import { processWithdrawals } from './withdrawals';

const LEASE = 'money-cron';
/** A run stops starting new work after this long (the lease lasts a bit longer). */
const RUN_MS = 45_000;
const LEASE_MS = 90_000;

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

export interface MoneyRun {
  ran: boolean;
  deposits: number;
  withdrawals: number;
  error?: string;
}

export async function runMoneyJobs(env: Env & { HOT_WALLET_KEY?: string }, deps: Pick<Deps, 'now' | 'sleep' | 'chain'>): Promise<MoneyRun> {
  const settings = moneySettings(env);
  if (!settings) return { ran: false, deposits: 0, withdrawals: 0 };
  const m: MoneyCtx = { db: env.DB, settings, chain: deps.chain(settings, env.HOT_WALLET_KEY), now: deps.now };
  const holder = crypto.randomUUID();
  const start = deps.now();
  if (!(await acquire(env.DB, holder, start))) return { ran: false, deposits: 0, withdrawals: 0 };
  const out: MoneyRun = { ran: true, deposits: 0, withdrawals: 0 };
  try {
    // Each part on its own: a failing RPC call in one must not stop the others.
    await checkPendingReports(m, undefined, 20).catch((e) => (out.error = `reports: ${String(e)}`));
    out.deposits = await scanDeposits(m).catch((e) => ((out.error = `scan: ${String(e)}`), 0));
    out.withdrawals = await processWithdrawals(m, start + RUN_MS, deps.sleep).catch((e) => ((out.error = `withdrawals: ${String(e)}`), 0));
  } finally {
    await release(env.DB, holder);
  }
  return out;
}
