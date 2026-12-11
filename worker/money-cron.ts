// Cloudflare Worker `gacha-dapp-money` (wrangler.money.toml): every minute it re-checks
// reported deposits, scans for unreported ones and pays queued withdrawals
// (server/money/jobs.ts). It is the only place that holds the withdrawal wallet's key
// (secret HOT_WALLET_KEY); the website never does.
import type { Env } from '../server/env';
import { viemChain } from '../server/money/chain';
import { runMoneyJobs } from '../server/money/jobs';

interface CronEnv extends Env {
  HOT_WALLET_KEY?: string;
}

async function run(env: CronEnv): Promise<void> {
  const r = await runMoneyJobs(env, {
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    chain: viemChain,
  });
  if (r.error) console.error('[money-cron]', JSON.stringify(r));
  else if (r.deposits || r.withdrawals) console.log('[money-cron]', JSON.stringify(r));
}

export default {
  async scheduled(_controller: ScheduledController, env: CronEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(run(env));
  },
  // No public endpoints.
  async fetch(): Promise<Response> {
    return new Response('Not found', { status: 404 });
  },
};
