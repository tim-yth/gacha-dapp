// Telegram messages to the owner, sent by the money cron worker (worker/money-cron.ts) every
// 5 minutes (server/money/cron-plan.ts; each run's lease writes D1 rows, so not every minute):
//   a. a withdrawal waits for review: amount, network, wallet, why, the player's totals, ✅ 核准 / ❌ 拒絕
//   b. on a network, the hot wallet can't cover the withdrawals waiting to be paid there, or its coin
//      for fees (BNB, POL, ETH, TRX) is low (at most once every 6 h per network and token / fee coin); the
//      sweeper wallet stopped for lack of that coin (server/money/sweeps.ts, at most once every 6 h)
//   c. a withdrawal failed (it was refunded), or has been paying for 15 minutes without finishing
//   d. money arrived from an unknown sender (an unmatched deposit of 1.00 or more)
//   f. a player added a withdrawal address (usable after WITHDRAW_ADDRESS_DELAY_MINUTES)
//   e. a short daily summary at 09:00 Asia/Taipei (NOTIFY_DAILY=off turns it off)
// Messages about one withdrawal, deposit or address name its network and link to that network's
// explorer, with addresses in its own form ("T…" on TRON) and its fee coin in its own decimals. Something is marked as told only after Telegram accepted the message, so a message that
// couldn't be sent is tried again on the next run; an own lease keeps two runs from sending
// the same thing. Failures and deposits from before notifications were first switched on (or
// older than 3 days) are not reported; the admin report still lists them.
import { getAddress, isAddress } from 'viem';
import type { Deps, Env } from '../env';
import type { ChainClient } from '../money/chain';
import { centsToRaw, moneySettings } from '../money/config';
import type { MoneySettings } from '../money/config';
import type { MoneyCtx } from '../money/deposits';
import { balancesWithin } from '../money/report';
import { sweeperLowGas } from '../money/sweeps';
import type { WithdrawalRow } from '../money/withdrawals';
import { notifySettings } from './config';
import { netById, netOf, playerTotals } from './data';
import type { DailyNumbers, Net, NewWithdrawAddress, Shortfall, UnmatchedDeposit } from './format';
import { dailyText, failedText, reviewButtons, reviewText, shortText, stuckText, sweeperGasText, taipeiDate, taipeiHour, unmatchedText, withdrawAddressText } from './format';
import type { Keyboard, TelegramClient } from './telegram';
import { TelegramError } from './telegram';

const LEASE = 'notify';
const LEASE_MS = 90_000;
/** Messages per run (Telegram allows about one a second per chat); the rest go out on the next run. */
const MAX_MESSAGES = 10;
const LOW_EVERY_MS = 6 * 3_600_000;
/** A withdrawal still being paid after this long is reported as stuck. */
const STUCK_MS = 15 * 60_000;
const LOOKBACK_MS = 3 * 24 * 3_600_000;
/** Smaller unknown deposits are usually dust or address-poisoning spam. */
const UNMATCHED_MIN_CENTS = 100;
/** Warn about the fee coin below this many times the network's minGasWei (paying stops below minGasWei,
 *  withdrawals.ts): 0.002 BNB on BNB Chain. */
const LOW_GAS_TIMES = 4n;
/** Daily summary from 09:00 to 12:00 Taiwan time (a late start the same morning still sends it). */
const DAILY_FROM_HOUR = 9;
const DAILY_UNTIL_HOUR = 12;
const DAY_MS = 24 * 3_600_000;

export interface NotifyRun {
  ran: boolean;
  sent: number;
  error?: string;
}

interface Run {
  /** The main network. */
  m: MoneyCtx;
  /** A network's chain client (built once per run). */
  chainOf: (s: MoneySettings) => ChainClient;
  tg: TelegramClient;
  owner: string;
  /** The main network (messages not about one network: the daily summary's title). */
  net: Net;
  hot: `0x${string}` | null;
  /** Reports start here: notifications first switched on, at most 3 days back. */
  from: number;
  daily: boolean;
  budget: number;
  out: NotifyRun;
}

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

async function stateAt(db: D1Database, key: string): Promise<number | null> {
  return (await db.prepare(`SELECT at FROM notify_state WHERE key = ?`).bind(key).first<{ at: number }>())?.at ?? null;
}

async function setState(db: D1Database, key: string, at: number): Promise<void> {
  await db.prepare(`INSERT INTO notify_state (key, at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at`).bind(key, at).run();
}

function errorText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 200);
}

/** The network of a withdrawal, deposit or address row. */
const netOfRow = (r: Run, chainId: number) => netById(r.m.settings, chainId);

/** State keys of the main network stay as they were before there were more networks. */
const onNet = (s: MoneySettings, key: string) => (s.main ? key : `${key}:${s.chainId}`);

/** Send one message to the owner. False when this run's budget is used up or Telegram refused.
 *  Only a refusal of this one message (a 400 about its content) lets the run go on to the next;
 *  anything else (Telegram down, 429, the owner hasn't pressed Start: "chat not found") ends
 *  sending for this run, and everything unsent is tried again next minute. */
async function deliver(r: Run, text: string, keyboard?: Keyboard): Promise<boolean> {
  if (r.budget <= 0) return false;
  r.budget--;
  try {
    await r.tg.sendMessage(r.owner, text, keyboard);
    r.out.sent++;
    return true;
  } catch (e) {
    r.out.error = `send: ${errorText(e)}`;
    const thisMessage = e instanceof TelegramError && e.code === 400 && !/chat not found|user not found|chat_id is empty/i.test(e.message);
    if (!thisMessage) r.budget = 0;
    return false;
  }
}

// a. withdrawals waiting for review
async function reviews(r: Run): Promise<void> {
  const { db } = r.m;
  const { results } = await db
    .prepare(
      `SELECT * FROM withdrawals WHERE status = 'review'
         AND (notified_at IS NULL OR (approved_at IS NOT NULL AND notified_at < approved_at))
       ORDER BY created_at LIMIT ?`,
    )
    .bind(MAX_MESSAGES)
    .all<WithdrawalRow>();
  for (const w of results) {
    const text = reviewText(netOfRow(r, w.chain_id), w, await playerTotals(db, w.account_id, w.id));
    if (!(await deliver(r, text, reviewButtons(w.id)))) {
      if (r.budget <= 0) return;
      continue;
    }
    await db.prepare(`UPDATE withdrawals SET notified_at = ? WHERE id = ?`).bind(r.m.now(), w.id).run();
  }
}

// c. failed (refunded) and stuck withdrawals
async function problems(r: Run): Promise<void> {
  const { db } = r.m;
  const now = r.m.now();
  const { results: failed } = await db
    .prepare(
      `SELECT * FROM withdrawals w WHERE status = 'failed' AND done_at >= ?
         AND NOT EXISTS (SELECT 1 FROM notify_state n WHERE n.key = 'failed:' || w.id)
       ORDER BY done_at LIMIT ?`,
    )
    .bind(r.from, MAX_MESSAGES)
    .all<WithdrawalRow>();
  for (const w of failed) {
    if (await deliver(r, failedText(netOfRow(r, w.chain_id), w))) await setState(db, `failed:${w.id}`, now);
    else if (r.budget <= 0) return;
  }

  // Being paid: remember when each was first seen, so one that never even gets sent
  // (no sent_at) is still noticed; forget the ones that finished.
  const { results: inflight } = await db
    .prepare(`SELECT * FROM withdrawals WHERE status IN ('signed', 'sent') ORDER BY nonce LIMIT 20`)
    .all<WithdrawalRow>();
  await db.batch([
    ...inflight.map((w) => db.prepare(`INSERT OR IGNORE INTO notify_state (key, at) VALUES (?, ?)`).bind(`inflight:${w.id}`, now)),
    db.prepare(
      `DELETE FROM notify_state WHERE key LIKE 'inflight:%'
         AND substr(key, 10) NOT IN (SELECT id FROM withdrawals WHERE status IN ('signed', 'sent'))`,
    ),
  ]);
  for (const w of inflight) {
    const seen = (await stateAt(db, `inflight:${w.id}`)) ?? now;
    const since = Math.min(seen, w.sent_at ?? seen);
    if (now - since < STUCK_MS || (await stateAt(db, `stuck:${w.id}`)) !== null) continue;
    if (await deliver(r, stuckText(netOfRow(r, w.chain_id), w, Math.floor((now - since) / 60_000)))) await setState(db, `stuck:${w.id}`, now);
    else if (r.budget <= 0) return;
  }
}

/** Chain reads of one network's check give up after this long. */
const CHAIN_READ_MS = 8_000;

function withinMs<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), ms)))]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

// b. hot wallet short, network by network (one message each)
type Owed = { chain_id: number; token_address: string; cents: number };

async function hotWalletOn(r: Run, s: MoneySettings, hot: `0x${string}`, owed: Owed[]): Promise<void> {
  const { db } = r.m;
  const chain = r.chainOf(s);
  const now = r.m.now();
  const due = async (key: string) => {
    const last = await stateAt(db, key);
    return last === null || now - last >= LOW_EVERY_MS;
  };
  const items: Shortfall[] = [];
  const keys: string[] = [];
  const wanted = s.tokens
    .map((t) => ({ t, cents: owed.filter((o) => o.token_address.toLowerCase() === t.address.toLowerCase()).reduce((a, o) => a + o.cents, 0) }))
    .filter((x) => x.cents > 0);
  // All reads first, within a time limit: a dead node must not keep this run past its lease (a second
  // run would then send the same message again).
  const [gas, ...haves] = await withinMs(
    Promise.all([chain.nativeBalance(hot), ...wanted.map((x) => chain.tokenBalance(x.t.address, hot))]),
    CHAIN_READ_MS,
  );
  for (const [i, { t, cents }] of wanted.entries()) {
    const need = centsToRaw(cents, t.decimals);
    const key = onNet(s, `low:${t.symbol}`);
    const have = haves[i];
    if (have >= need || !(await due(key))) continue;
    items.push({ kind: 'token', symbol: t.symbol, decimals: t.decimals, have, need });
    keys.push(key);
  }
  const gasKey = onNet(s, `low:${s.nativeSymbol}`);
  if (gas < LOW_GAS_TIMES * s.minGasWei && (await due(gasKey))) {
    items.push({ kind: 'gas', have: gas, stopAt: s.minGasWei });
    keys.push(gasKey);
  }
  if (items.length && (await deliver(r, shortText(netOf(s), hot, items)))) {
    for (const k of keys) await setState(db, k, now);
  }
}

async function hotWallet(r: Run): Promise<void> {
  if (!r.hot) return;
  const { results: owed } = await r.m.db
    .prepare(
      `SELECT chain_id, token_address, COALESCE(SUM(amount_cents), 0) AS cents FROM withdrawals
       WHERE status IN ('queued', 'review') GROUP BY chain_id, token_address`,
    )
    .all<Owed>();
  // Each network on its own: one network's node being down must not hide another's shortfall.
  const errors: string[] = [];
  for (const s of r.m.settings.networks) {
    if (r.budget <= 0) break;
    await hotWalletOn(r, s, r.hot, owed.filter((o) => o.chain_id === s.chainId)).catch((e) => errors.push(`${s.chainId} ${errorText(e)}`));
  }
  if (errors.length) throw new Error(errors.join(' · '));
}

// b. sweeper wallet short of its network's coin for fees (it noted so in sweep_state; it has no key here)
async function sweeperWallet(r: Run): Promise<void> {
  for (const s of r.m.settings.networks) {
    const low = await sweeperLowGas(r.m.db, s);
    if (!low) continue;
    const now = r.m.now();
    const key = onNet(s, 'low:sweeper');
    const last = await stateAt(r.m.db, key);
    if (last !== null && now - last < LOW_EVERY_MS) continue;
    if (await deliver(r, sweeperGasText(netOf(s), low))) await setState(r.m.db, key, now);
  }
}

// d. money from unknown senders
async function unmatched(r: Run): Promise<void> {
  const { db } = r.m;
  const { results } = await db
    .prepare(
      `SELECT id, account_id, chain_id, token, from_address, tx_hash, amount_cents FROM deposits
       WHERE status = 'unmatched' AND notified_at IS NULL AND created_at >= ? AND amount_cents >= ?
       ORDER BY created_at LIMIT ?`,
    )
    .bind(r.from, UNMATCHED_MIN_CENTS, MAX_MESSAGES)
    .all<UnmatchedDeposit & { id: string; chain_id: number }>();
  for (const d of results) {
    if (await deliver(r, unmatchedText(netOfRow(r, d.chain_id), d))) {
      await db.prepare(`UPDATE deposits SET notified_at = ? WHERE id = ?`).bind(r.m.now(), d.id).run();
    } else if (r.budget <= 0) return;
  }
}

// f. new withdrawal addresses
async function newAddresses(r: Run): Promise<void> {
  const { db } = r.m;
  const { results } = await db
    .prepare(
      `SELECT w.account_id, w.chain_id, w.address, w.label, w.active_at, a.display_name, a.kind, a.address AS account_address
       FROM withdraw_addresses w JOIN accounts a ON a.id = w.account_id
       WHERE w.notified_at IS NULL AND w.removed_at IS NULL AND w.created_at >= ?
       ORDER BY w.created_at LIMIT ?`,
    )
    .bind(r.from, MAX_MESSAGES)
    .all<NewWithdrawAddress & { account_id: string; chain_id: number }>();
  for (const a of results) {
    if (await deliver(r, withdrawAddressText(netOfRow(r, a.chain_id), a, r.net))) {
      await db
        .prepare(`UPDATE withdraw_addresses SET notified_at = ? WHERE account_id = ? AND chain_id = ? AND address = ?`)
        .bind(r.m.now(), a.account_id, a.chain_id, a.address)
        .run();
    } else if (r.budget <= 0) return;
  }
}

// e. daily summary
async function daily(r: Run): Promise<void> {
  const now = r.m.now();
  const hour = taipeiHour(now);
  if (!r.daily || hour < DAILY_FROM_HOUR || hour >= DAILY_UNTIL_HOUR) return;
  const key = `daily:${taipeiDate(now)}`;
  const { db } = r.m;
  if ((await stateAt(db, key)) !== null) return;
  const day = now - DAY_MS;
  const n = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM deposits WHERE status = 'credited' AND created_at >= ?) AS deposits,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM deposits WHERE status = 'credited' AND created_at >= ?) AS depositCents,
         (SELECT COUNT(*) FROM withdrawals WHERE status = 'done' AND done_at >= ?) AS paid,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE status = 'done' AND done_at >= ?) AS paidCents,
         (SELECT COUNT(*) FROM withdrawals WHERE status = 'failed' AND done_at >= ?) AS failed,
         (SELECT COUNT(*) FROM deposits WHERE status = 'unmatched' AND created_at >= ?) AS unmatched,
         (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE status IN ('review', 'queued', 'signed', 'sent')) AS owedCents,
         (SELECT COUNT(*) FROM withdrawals WHERE status = 'review') AS review,
         (SELECT COALESCE(SUM(balance_cents), 0) FROM accounts WHERE kind IN ('wallet', 'google')) AS playerCents`,
    )
    .bind(day, day, day, day, day, day)
    .first<Omit<DailyNumbers, 'hot'>>();
  if (!n) return;
  const hotAddress = r.hot;
  const hot = hotAddress
    ? {
        address: hotAddress,
        networks: await Promise.all(
          r.m.settings.networks.map(async (s) => ({ net: netOf(s), balances: await balancesWithin({ ...r.m, settings: s, chain: r.chainOf(s) }, hotAddress) })),
        ),
      }
    : null;
  if (await deliver(r, dailyText(r.net, now, { ...n, hot }))) await setState(db, key, now);
}

export async function runNotifyJobs(
  env: Env & { HOT_WALLET_KEY?: string },
  deps: Pick<Deps, 'now' | 'chain' | 'telegram'>,
): Promise<NotifyRun> {
  const ns = notifySettings(env);
  const settings = ns && moneySettings(env);
  if (!ns || !settings) return { ran: false, sent: 0 };
  const db = env.DB;
  const holder = crypto.randomUUID();
  const start = deps.now();
  if (!(await acquire(db, holder, start))) return { ran: false, sent: 0 };
  const out: NotifyRun = { ran: true, sent: 0 };
  try {
    await db.prepare(`INSERT OR IGNORE INTO notify_state (key, at) VALUES ('since', ?)`).bind(start).run();
    const since = (await stateAt(db, 'since')) ?? start;
    const chains = new Map<number, ChainClient>();
    const chainOf = (s: MoneySettings): ChainClient => {
      let c = chains.get(s.chainId);
      if (!c) chains.set(s.chainId, (c = deps.chain(s, env.HOT_WALLET_KEY)));
      return c;
    };
    const chain = chainOf(settings);
    const configured = env.HOT_WALLET_ADDRESS?.trim();
    const r: Run = {
      m: { db, settings, chain, now: deps.now },
      chainOf,
      tg: deps.telegram(ns.token),
      owner: ns.ownerId,
      net: netOf(settings),
      hot: chain.hotAddress() ?? (configured && isAddress(configured) ? getAddress(configured) : null),
      from: Math.max(since, start - LOOKBACK_MS),
      daily: ns.daily,
      budget: MAX_MESSAGES,
      out,
    };
    // Each part on its own: a failing chain call in one must not stop the others.
    for (const [name, part] of [['reviews', reviews], ['problems', problems], ['wallet', hotWallet], ['sweeper', sweeperWallet], ['deposits', unmatched], ['addresses', newAddresses], ['daily', daily]] as const) {
      if (r.budget <= 0) break;
      await part(r).catch((e) => (out.error = `${name}: ${errorText(e)}`));
    }
  } finally {
    await release(db, holder);
  }
  return out;
}
