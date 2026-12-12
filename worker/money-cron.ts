// Cloudflare Worker `gacha-dapp-money` (wrangler.money.toml): every minute it sells back cards
// whose 72 hours ended (server/cards.ts sweepExpiredCards), re-checks
// reported deposits, scans for unreported ones and pays queued withdrawals
// (server/money/jobs.ts), then anchors seed commitments and settled rounds on chain
// (server/anchor/jobs.ts, own lease; it can never hold up or break the money jobs).
// In between it sends the owner's Telegram messages (server/notify/jobs.ts, own lease,
// NOTIFY=on and secret TELEGRAM_BOT_TOKEN): withdrawals to review, problems, a daily summary.
// Last, it sweeps players' own deposit addresses into the withdrawal wallet
// (server/money/sweeps.ts, own lease; DEPOSIT_FACTORY, DEPOSIT_FORWARDER and secret SWEEP_KEY).
// It is the only place that holds the withdrawal wallet's key (secret HOT_WALLET_KEY), the
// anchor wallet's key (secret ANCHOR_KEY) and the sweeper's key (secret SWEEP_KEY); the
// website never does.
import type { Env } from '../server/env';
import { sweepExpiredCards } from '../server/cards';
import { viemAnchorChain } from '../server/anchor/chain';
import { runAnchorJobs } from '../server/anchor/jobs';
import { viemChain } from '../server/money/chain';
import { runMoneyJobs } from '../server/money/jobs';
import { viemSweepChain } from '../server/money/sweep-chain';
import { runSweepJobs } from '../server/money/sweeps';
import { runNotifyJobs } from '../server/notify/jobs';
import { telegramClient } from '../server/notify/telegram';

interface CronEnv extends Env {
  HOT_WALLET_KEY?: string;
  ANCHOR_KEY?: string;
  SWEEP_KEY?: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function run(env: CronEnv): Promise<void> {
  // Cards whose 72 hours ended are sold back to their owners' balances (needs no keys).
  try {
    const sold = await sweepExpiredCards(env.DB, Date.now());
    if (sold) console.log('[cards-cron]', JSON.stringify({ sold }));
  } catch (e) {
    console.error('[cards-cron]', e instanceof Error ? e.message : e);
  }
  try {
    const r = await runMoneyJobs(env, { now: () => Date.now(), sleep, chain: viemChain });
    if (r.error) console.error('[money-cron]', JSON.stringify(r));
    else if (r.deposits || r.withdrawals) console.log('[money-cron]', JSON.stringify(r));
  } catch (e) {
    console.error('[money-cron]', e);
  }
  try {
    const n = await runNotifyJobs(env, { now: () => Date.now(), chain: viemChain, telegram: (token) => telegramClient(token) });
    if (n.error) console.error('[notify-cron]', JSON.stringify(n));
    else if (n.sent) console.log('[notify-cron]', JSON.stringify(n));
  } catch (e) {
    console.error('[notify-cron]', e instanceof Error ? e.message : e);
  }
  try {
    const a = await runAnchorJobs(env, { now: () => Date.now(), sleep, chain: viemAnchorChain });
    if (a.error) console.error('[anchor-cron]', JSON.stringify(a));
    else if (a.batched || a.confirmed) console.log('[anchor-cron]', JSON.stringify(a));
  } catch (e) {
    console.error('[anchor-cron]', e);
  }
  // Errors are only logged: sweeping can never hold up or break the jobs above.
  try {
    const w = await runSweepJobs(env, { now: () => Date.now(), sleep, sweepChain: viemSweepChain });
    if (w.error) console.error('[sweep-cron]', JSON.stringify(w));
    else if (w.swept || w.lowGas) console.log('[sweep-cron]', JSON.stringify(w));
  } catch (e) {
    console.error('[sweep-cron]', e instanceof Error ? e.message : e);
  }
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
