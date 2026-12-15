// The money cron worker's job (worker/money-cron.ts, every minute), on every network side by side:
// re-check reported deposits, scan for unreported ones (every SCAN_EVERY_MINUTES, cron-plan.ts), pay
// queued withdrawals. A D1 lease per network keeps withdrawals from being paid by two runs at once, and
// a slow network never holds up the others.
//
// The lease is taken only when there are withdrawals to pay or follow: taking and releasing it writes
// two rows, every network every minute (~20,000 rows a day of D1's 100,000 free). The rest is safe
// without it, because it can run twice at once without harm:
//   - checkPendingReports: a transfer is credited once (recordTransfer's guard and UNIQUE chain_id +
//     tx_hash + log_index), and a report only moves on from 'pending' once; the website checks the same
//     reports outside any lease anyway (reportDeposit);
//   - assignMissingAddresses: INSERT OR IGNORE of addresses that only depend on the account;
//   - scanDeposits: recordTransfer as above, and the cursor only ever moves forward.
import type { Deps, Env } from '../env';
import { moneySettings, retiredNetwork } from './config';
import type { MoneySettings } from './config';
import type { MoneyCtx } from './deposits';
import { assignMissingAddresses } from './addresses';
import { checkPendingReports, scanDeposits } from './deposits';
import { processWithdrawals } from './withdrawals';
import { minuteOf, scanDue } from './cron-plan';

/** The main network keeps the lease name it had before there were more networks. */
function leaseOf(s: MoneySettings): string {
  return s.main ? 'money-cron' : `money-cron:${s.chainId}`;
}
/** A run stops starting new payouts this long after it started (the lease lasts LEASE_MS from when it is taken). */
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
  /** The run went ahead; false when money is off, or withdrawals were waiting and another run holds the lease. */
  ran: boolean;
  deposits: number;
  withdrawals: number;
  error?: string;
}

type MoneyEnv = Env & { HOT_WALLET_KEY?: string };
type MoneyDeps = Pick<Deps, 'now' | 'sleep' | 'chain'>;

export interface MoneyRunOptions {
  /** The cron's minute (minuteOf its scheduled time); default: now. */
  minute?: number;
  /** 'due': scan for unreported deposits only in the network's slot (cron-plan.ts); 'all': scan now. */
  scan?: 'due' | 'all';
}

/** Is a withdrawal on this network waiting to be paid or being paid? (One read; no lease without one.) */
async function withdrawalsWaiting(db: D1Database, chainId: number): Promise<boolean> {
  const r = await db
    .prepare(`SELECT 1 AS x FROM withdrawals WHERE chain_id = ? AND status IN ('queued', 'signed', 'sent') LIMIT 1`)
    .bind(chainId)
    .first();
  return !!r;
}

/** One network's run. Never throws: a failure is in `error`. */
async function runNetwork(env: MoneyEnv, settings: MoneySettings, deps: MoneyDeps, scan: boolean): Promise<MoneyRun> {
  const tag = settings.main ? '' : `${settings.chainId} `;
  const start = deps.now();
  const out: MoneyRun = { ran: true, deposits: 0, withdrawals: 0 };
  try {
    const m: MoneyCtx = { db: env.DB, settings, chain: deps.chain(settings, env.HOT_WALLET_KEY), now: deps.now };
    // Without the lease (see the top of this file). Each part on its own: a failing RPC call in one must not stop the others.
    await checkPendingReports(m, undefined, 20).catch((e) => (out.error = `${tag}reports: ${String(e)}`));
    await assignMissingAddresses(m).catch((e) => (out.error = `${tag}addresses: ${String(e)}`));
    if (scan) out.deposits = await scanDeposits(m).catch((e) => ((out.error = `${tag}scan: ${String(e)}`), 0));
    // Paying: under the lease, and only when there is something to pay or follow.
    if (!m.chain.hotAddress() || !(await withdrawalsWaiting(env.DB, settings.chainId))) return out;
    const holder = crypto.randomUUID();
    const lease = leaseOf(settings);
    if (!(await acquire(env.DB, lease, holder, deps.now()))) return { ...out, ran: false };
    try {
      out.withdrawals = await processWithdrawals(m, start + RUN_MS, deps.sleep).catch((e) => ((out.error = `${tag}withdrawals: ${String(e)}`), 0));
    } finally {
      await release(env.DB, lease, holder).catch(() => {});
    }
  } catch (e) {
    out.error = `${tag}${String(e)}`;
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
export async function runMoneyJobs(env: MoneyEnv, deps: MoneyDeps, chainId?: number, opts: MoneyRunOptions = {}): Promise<MoneyRun> {
  const all = await cronNetworks(env);
  const networks = all.filter((n) => chainId === undefined || n.chainId === chainId);
  if (networks.length === 0) return { ran: false, deposits: 0, withdrawals: 0 };
  const minute = opts.minute ?? minuteOf(deps.now());
  const configured = all[0]?.networks ?? [];
  const runs = await Promise.all(
    networks.map((n) => runNetwork(env, n, deps, opts.scan === 'all' || scanDue(minute, n.chainId, configured))),
  );
  const errors = runs.map((r) => r.error).filter(Boolean);
  return {
    ran: runs.some((r) => r.ran),
    deposits: runs.reduce((a, r) => a + r.deposits, 0),
    withdrawals: runs.reduce((a, r) => a + r.withdrawals, 0),
    ...(errors.length ? { error: errors.join(' · ') } : {}),
  };
}
