// Cloudflare Worker `gacha-dapp-money` (wrangler.money.toml): every minute it sells back cards
// whose 72 hours ended (server/cards.ts sweepExpiredCards), then runs each job that is due this minute
// (server/money/cron-plan.ts cronJobs) in its own invocation through the SELF service binding — a Worker
// on the free plan may make only 50 outside requests per invocation, and seven networks' node calls
// together are more than that:
//   money:<chainId>  every minute: re-check reported deposits, pay queued withdrawals (lease only when
//                    there are some); every 5 minutes per network, staggered: scan for unreported
//                    deposits (server/money/jobs.ts);
//   sweep:<chainId>  every minute: sweep players' own deposit addresses into the withdrawal wallet, lease
//                    only when there is something to sweep (server/money/sweeps.ts);
//   notify           every 5 minutes: the owner's Telegram messages (server/notify/jobs.ts, NOTIFY=on, TELEGRAM_BOT_TOKEN);
//   anchor           every 5 minutes: seed commitments and settled rounds on chain (server/anchor/jobs.ts).
// An idle minute writes (almost) no D1 rows: the free plan allows 100,000 a day (docs/money/README.md → D1 寫入量).
// Each job's failure is only logged and never holds up the others.
// It is the only place that holds the withdrawal wallet's key (secret HOT_WALLET_KEY), the
// anchor wallet's key (secret ANCHOR_KEY) and the sweeper's key (secret SWEEP_KEY); the
// website never does.
import type { Env } from '../server/env';
import { sweepExpiredCards } from '../server/cards';
import { viemAnchorChain } from '../server/anchor/chain';
import { anchorSettings } from '../server/anchor/config';
import { runAnchorJobs } from '../server/anchor/jobs';
import { moneyChain, moneySweepChain } from '../server/money/clients';
import { cronJobs, minuteOf } from '../server/money/cron-plan';
import { cronNetworks, runMoneyJobs } from '../server/money/jobs';
import { runSweepJobs } from '../server/money/sweeps';
import { notifySettings } from '../server/notify/config';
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

/** One job: 'money:<chainId>' (deposits + withdrawals of that network), 'sweep:<chainId>', 'notify' or 'anchor'.
 *  `minute` is the cron's (minuteOf its scheduled time): the network's deposit scan runs in its slot of it. */
async function job(env: CronEnv, name: string, minute: number): Promise<void> {
  const now = () => Date.now();
  const [, kind, id] = /^(money|sweep):(\d+)$/.exec(name) ?? [];
  const chainId = Number(id);
  if (kind === 'money') {
    try {
      const r = await runMoneyJobs(env, { now, sleep, chain: moneyChain }, chainId, { minute, scan: 'due' });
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

async function run(env: CronEnv, scheduledTime: number): Promise<void> {
  // Cards whose 72 hours ended are sold back to their owners' balances (needs no keys).
  try {
    const sold = await sweepExpiredCards(env.DB, Date.now());
    if (sold) console.log('[cards-cron]', JSON.stringify({ sold }));
  } catch (e) {
    console.error('[cards-cron]', e instanceof Error ? e.message : e);
  }
  const minute = minuteOf(scheduledTime);
  const networks = await cronNetworks(env);
  const sweeper = !!env.SWEEP_KEY?.trim();
  const jobs = cronJobs(
    minute,
    networks.map((n) => ({ chainId: n.chainId, sweeps: sweeper && !!n.depositFactory && !!n.depositForwarder })),
    { notify: !!notifySettings(env), anchor: !!anchorSettings(env) },
  );
  // Each job in its own invocation (a Worker on the free plan may make only 50 outside requests per
  // invocation, and seven networks' node calls are more than that); without the binding, one by one here.
  const self = env.SELF;
  if (!self) {
    for (const name of jobs) await job(env, name, minute);
    return;
  }
  await Promise.all(
    jobs.map((name) =>
      self
        .fetch(`https://money-cron/job?name=${encodeURIComponent(name)}&minute=${minute}`, { method: 'POST' })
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
  async scheduled(controller: ScheduledController, env: CronEnv): Promise<void> {
    await run(env, controller.scheduledTime || Date.now());
  },
  // Only this Worker calls itself (service binding SELF; workers_dev is off and it has no routes).
  async fetch(request: Request, env: CronEnv): Promise<Response> {
    const url = new URL(request.url);
    const name = url.searchParams.get('name') ?? '';
    if (request.method !== 'POST' || url.pathname !== '/job' || !/^((money|sweep):\d+|notify|anchor)$/.test(name)) return new Response('Not found', { status: 404 });
    const minute = Number(url.searchParams.get('minute'));
    await job(env, name, Number.isSafeInteger(minute) && minute > 0 ? minute : minuteOf(Date.now()));
    return new Response('ok');
  },
};
