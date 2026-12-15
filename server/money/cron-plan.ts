// The money cron's plan (worker/money-cron.ts): which jobs are due in a given minute. Pure, so the
// cadence is tested on its own (test/cron-plan.test.ts) and the same minute always gives the same jobs.
//
// Why not everything every minute: D1's free plan allows 100,000 rows written per day for the whole
// account, and the cron alone used to write ~83,000 with nobody playing (docs/money/README.md →
// D1 寫入量). Now an idle minute writes (almost) nothing:
//   money:<chainId>  every minute: reported deposits (the website's 「我已轉帳」) are re-checked at once,
//                    queued withdrawals are paid at once; both only read D1 when there is nothing to do.
//                    The scan for unreported deposits runs every SCAN_EVERY_MINUTES, networks staggered.
//   sweep:<chainId>  every minute: it only reads unless there is something to sweep (sweeps.ts sweepWork).
//   notify, anchor   every NOTIFY_EVERY_MINUTES (a lease each, 2 rows written per run).

/** Each network scans for unreported deposits once every this many minutes (in its own slot). */
export const SCAN_EVERY_MINUTES = 5;
/** The owner's Telegram messages and the anchor batches run once every this many minutes… */
export const NOTIFY_EVERY_MINUTES = 5;
/** …in these minutes of the cycle (apart, so they never share a minute). */
export const NOTIFY_SLOT = 0;
export const ANCHOR_SLOT = 2;

/** Whole minutes since 1970 (the cron's clock). */
export function minuteOf(ms: number): number {
  return Math.floor(ms / 60_000);
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** A network's minute in the scan cycle: its place in the configured networks (main first), so seven
 *  networks spread over the five minutes; a network not configured any more uses its chain id. */
export function scanSlot(chainId: number, networks: readonly { chainId: number }[]): number {
  const i = networks.findIndex((n) => n.chainId === chainId);
  return mod(i >= 0 ? i : chainId, SCAN_EVERY_MINUTES);
}

/** Does this network scan for unreported deposits in this minute? */
export function scanDue(minute: number, chainId: number, networks: readonly { chainId: number }[]): boolean {
  return mod(minute, SCAN_EVERY_MINUTES) === scanSlot(chainId, networks);
}

export interface PlanNetwork {
  chainId: number;
  /** The network has deposit contracts and the cron has the sweeper key (sweeps.ts runSweepJobs). */
  sweeps: boolean;
}

export interface PlanWork {
  /** NOTIFY=on with a bot token and owner (server/notify/config.ts). */
  notify: boolean;
  /** ANCHOR=on with a contract (server/anchor/config.ts). */
  anchor: boolean;
}

/** The jobs to fan out in `minute` (minuteOf the cron's scheduled time). */
export function cronJobs(minute: number, networks: readonly PlanNetwork[], work: PlanWork): string[] {
  const cycle = mod(minute, NOTIFY_EVERY_MINUTES);
  return [
    ...networks.map((n) => `money:${n.chainId}`),
    ...networks.filter((n) => n.sweeps).map((n) => `sweep:${n.chainId}`),
    ...(work.notify && cycle === NOTIFY_SLOT ? ['notify'] : []),
    ...(work.anchor && cycle === ANCHOR_SLOT ? ['anchor'] : []),
  ];
}
