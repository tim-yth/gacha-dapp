// Cloudflare Worker `gacha-dapp-money` (wrangler.money.toml): every minute it sells back cards
// whose 72 hours ended (server/cards.ts sweepExpiredCards), then runs each job in its own invocation
// through the SELF service binding — a Worker on the free plan may make only 50 outside requests per
// invocation, and seven networks' node calls together are more than that:
//   money:<chainId>  re-check reported deposits, scan for unreported ones, pay queued withdrawals
//                    (server/money/jobs.ts, a lease per network);
//   sweep:<chainId>  sweep players' own deposit addresses into the withdrawal wallet (server/money/sweeps.ts);
//   notify           the owner's Telegram messages (server/notify/jobs.ts, NOTIFY=on, TELEGRAM_BOT_TOKEN);
//   anchor           seed commitments and settled rounds on chain (server/anchor/jobs.ts).
// Each job's failure is only logged and never holds up the others.
// It is the only place that holds the withdrawal wallet's key (secret HOT_WALLET_KEY), the
// anchor wallet's key (secret ANCHOR_KEY) and the sweeper's key (secret SWEEP_KEY); the
// website never does.
import type { Env } from '../server/env';
import { sweepExpiredCards } from '../server/cards';
import { viemAnchorChain } from '../server/anchor/chain';
import { runAnchorJobs } from '../server/anchor/jobs';
import { moneyChain, moneySweepChain } from '../server/money/clients';
import { cronNetworks, runMoneyJobs } from '../server/money/jobs';
import { runSweepJobs } from '../server/money/sweeps';
import { runNotifyJobs } from '../server/notify/jobs';
import { telegramClient } from '../server/notify/telegram';

interface CronEnv extends Env {
  HOT_WALLET_KEY?: string;
  ANCHOR_KEY?: string;
  SWEEP_KEY?: string;
  /** This Worker itself (service binding in wrangler.money.toml): each job runs in its own invocation. */
  SELF?: Fetcher;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One job: 'money:<chainId>' (deposits + withdrawals of that network), 'sweep:<chainId>', 'notify' or 'anchor'. */
async function job(env: CronEnv, name: string): Promise<void> {
  const now = () => Date.now();
  const [, kind, id] = /^(money|sweep):(\d+)$/.exec(name) ?? [];
  const chainId = Number(id);
  if (kind === 'money') {
    try {
      const r = await runMoneyJobs(env, { now, sleep, chain: moneyChain }, chainId);
      if (r.error) console.error('[money-cron]', JSON.stringify(r));
      else if (r.deposits || r.withdrawals) console.log('[money-cron]', JSON.stringify(r));
    } catch (e) {
      console.error('[money-cron]', chainId, e);
    }
  } else if (kind === 'sweep') {
    // Errors are only logged: sweeping can never hold up or break the other jobs.
    try {
      const w = await runSweepJobs(env, { now, sleep, sweepChain: moneySweepChain }, chainId);
      if (w.error) console.error('[sweep-cron]', JSON.stringify(w));
      else if (w.swept || w.lowGas) console.log('[sweep-cron]', JSON.stringify(w));
    } catch (e) {
      console.error('[sweep-cron]', chainId, e instanceof Error ? e.message : e);
    }
  } else if (name === 'notify') {
    try {
      const n = await runNotifyJobs(env, { now, chain: moneyChain, telegram: (token) => telegramClient(token) });
      if (n.error) console.error('[notify-cron]', JSON.stringify(n));
      else if (n.sent) console.log('[notify-cron]', JSON.stringify(n));
    } catch (e) {
      console.error('[notify-cron]', e instanceof Error ? e.message : e);
    }
  } else if (name === 'anchor') {
    try {
      const a = await runAnchorJobs(env, { now, sleep, chain: viemAnchorChain });
      if (a.error) console.error('[anchor-cron]', JSON.stringify(a));
      else if (a.batched || a.confirmed) console.log('[anchor-cron]', JSON.stringify(a));
    } catch (e) {
      console.error('[anchor-cron]', e);
    }
  }
}

async function run(env: CronEnv): Promise<void> {
  // Cards whose 72 hours ended are sold back to their owners' balances (needs no keys).
  try {
    const sold = await sweepExpiredCards(env.DB, Date.now());
    if (sold) console.log('[cards-cron]', JSON.stringify({ sold }));
  } catch (e) {
    console.error('[cards-cron]', e instanceof Error ? e.message : e);
  }
  const networks = await cronNetworks(env);
  const jobs = [...networks.map((n) => `money:${n.chainId}`), ...networks.map((n) => `sweep:${n.chainId}`), 'notify', 'anchor'];
  // Each job in its own invocation (a Worker on the free plan may make only 50 outside requests per
  // invocation, and seven networks' node calls are more than that); without the binding, one by one here.
  const self = env.SELF;
  if (!self) {
    for (const name of jobs) await job(env, name);
    return;
  }
  await Promise.all(
    jobs.map((name) =>
      self
        .fetch(`https://money-cron/job?name=${encodeURIComponent(name)}`, { method: 'POST' })
        .then(async (r) => {
          await r.text(); // read the answer, or the job's invocation is logged as canceled
          if (!r.ok) console.error('[cron-fanout]', name, r.status);
        })
        .catch((e) => console.error('[cron-fanout]', name, e instanceof Error ? e.message : e)),
    ),
  );
}

export default {
  // Awaited, not waitUntil: work handed to waitUntil gets only 30 s more, which would cancel the jobs
  // still running in their own invocations; a cron handler itself may run for minutes.
  async scheduled(_controller: ScheduledController, env: CronEnv): Promise<void> {
    await run(env);
  },
  // Only this Worker calls itself (service binding SELF; workers_dev is off and it has no routes).
  async fetch(request: Request, env: CronEnv): Promise<Response> {
    const url = new URL(request.url);
    const name = url.searchParams.get('name') ?? '';
    if (request.method !== 'POST' || url.pathname !== '/job' || !/^((money|sweep):\d+|notify|anchor)$/.test(name)) return new Response('Not found', { status: 404 });
    await job(env, name);
    return new Response('ok');
  },
};
