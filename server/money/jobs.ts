// The money cron worker's job (worker/money-cron.ts, every minute), on every network side by side:
// re-check reported deposits, scan for unreported ones, pay queued withdrawals. A D1 lease per
// network keeps runs from overlapping, so withdrawals are never paid by two runs at once, and a
// slow network never holds up the others.
import type { Deps, Env } from '../env';
import { moneySettings, retiredNetwork } from './config';
import type { MoneySettings } from './config';
import type { MoneyCtx } from './deposits';
import { assignMissingAddresses } from './addresses';
import { checkPendingReports, scanDeposits } from './deposits';
import { processWithdrawals } from './withdrawals';

/** The main network keeps the lease name it had before there were more networks. */
function leaseOf(s: MoneySettings): string {
  return s.main ? 'money-cron' : `money-cron:${s.chainId}`;
}
/** A run stops starting new work after this long (the lease lasts a bit longer). */
const RUN_MS = 45_000;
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

export interface MoneyRun {
  ran: boolean;
  deposits: number;
  withdrawals: number;
  error?: string;
}

type MoneyEnv = Env & { HOT_WALLET_KEY?: string };
type MoneyDeps = Pick<Deps, 'now' | 'sleep' | 'chain'>;

/** One network's run, under that network's lease. Never throws: a failure is in `error`. */
async function runNetwork(env: MoneyEnv, settings: MoneySettings, deps: MoneyDeps): Promise<MoneyRun> {
  const tag = settings.main ? '' : `${settings.chainId} `;
  const holder = crypto.randomUUID();
  const lease = leaseOf(settings);
  const start = deps.now();
  try {
    if (!(await acquire(env.DB, lease, holder, start))) return { ran: false, deposits: 0, withdrawals: 0 };
  } catch (e) {
    return { ran: false, deposits: 0, withdrawals: 0, error: `${tag}lease: ${String(e)}` };
  }
  const out: MoneyRun = { ran: true, deposits: 0, withdrawals: 0 };
  try {
    const m: MoneyCtx = { db: env.DB, settings, chain: deps.chain(settings, env.HOT_WALLET_KEY), now: deps.now };
    // Each part on its own: a failing RPC call in one must not stop the others.
    await checkPendingReports(m, undefined, 20).catch((e) => (out.error = `${tag}reports: ${String(e)}`));
    await assignMissingAddresses(m).catch((e) => (out.error = `${tag}addresses: ${String(e)}`));
    out.deposits = await scanDeposits(m).catch((e) => ((out.error = `${tag}scan: ${String(e)}`), 0));
    out.withdrawals = await processWithdrawals(m, start + RUN_MS, deps.sleep).catch((e) => ((out.error = `${tag}withdrawals: ${String(e)}`), 0));
  } catch (e) {
    out.error = `${tag}${String(e)}`;
  } finally {
    await release(env.DB, lease, holder).catch(() => {});
  }
  return out;
}

/** Networks taken out of MONEY_CHAINS that still have withdrawals being paid or waiting to be: they are
 *  still followed (retiredNetwork has no tokens, so nothing new is paid there — queued ones go to review,
 *  where the operator rejects them and the player gets the money back). */
async function retiredNetworks(env: MoneyEnv, settings: MoneySettings): Promise<MoneySettings[]> {
  const { results } = await env.DB
    .prepare(`SELECT DISTINCT chain_id FROM withdrawals WHERE status IN ('queued', 'signed', 'sent')`)
    .all<{ chain_id: number }>();
  return results.map((r) => retiredNetwork(settings, r.chain_id)).filter((n): n is MoneySettings => n !== null);
}

/** Every network the cron must run: the configured ones, then taken-out ones with withdrawals still in flight. */
export async function cronNetworks(env: MoneyEnv): Promise<MoneySettings[]> {
  const settings = moneySettings(env);
  if (!settings) return [];
  const retired = await retiredNetworks(env, settings).catch((e) => (console.error('[money] retired networks', e), []));
  return [...settings.networks, ...retired];
}

/** All networks side by side, or only `chainId` (the cron worker gives each network its own invocation,
 *  worker/money-cron.ts, so one network's node calls never count against another's limit). */
export async function runMoneyJobs(env: MoneyEnv, deps: MoneyDeps, chainId?: number): Promise<MoneyRun> {
  const networks = (await cronNetworks(env)).filter((n) => chainId === undefined || n.chainId === chainId);
  if (networks.length === 0) return { ran: false, deposits: 0, withdrawals: 0 };
  const runs = await Promise.all(networks.map((n) => runNetwork(env, n, deps)));
  const errors = runs.map((r) => r.error).filter(Boolean);
  return {
    ran: runs.some((r) => r.ran),
    deposits: runs.reduce((a, r) => a + r.deposits, 0),
    withdrawals: runs.reduce((a, r) => a + r.withdrawals, 0),
    ...(errors.length ? { error: errors.join(' · ') } : {}),
  };
}
