// Operator dashboard numbers: overview, trend series and per-game RTP (GET /api/admin/*).
// Time ranges use the time prefix of plays.id / accounts.id (server/util.ts timePrefix),
// so a range is an index range scan instead of a full table read.
import type {
  AdminBucket, AdminGameRow, AdminGamesResponse, AdminHotWallet, AdminHotWalletNetwork, AdminOverviewResponse, AdminRange, AdminRtpFlag,
  AdminSeriesPoint, AdminSeriesResponse,
} from '../shared/admin-types';
import { ADMIN_RANGES } from '../shared/admin-types';
import { GAMES } from '../shared/catalog';
import type { GameId } from '../shared/catalog';
import { sweepExpiredCards } from './cards';
import { isTestnet } from './config';
import type { C } from './env';
import { fail } from './errors';
import { moneySettings } from './money/config';
import type { MoneySettings } from './money/config';
import { addressOn, balancesWithin } from './money/report';
import { timePrefix, usdt } from './util';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Days and hours are Asia/Taipei (UTC+8, no daylight saving). */
export const TZ_OFFSET_MS = 8 * HOUR;
const RANGE_MS: Record<AdminRange, number | null> = { '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY, all: null };
/** A game needs this many settled rounds in the range before its RTP is judged. */
export const MIN_ROUNDS_FOR_RTP = 1000;

export function parseRange(raw: string | undefined, fallback: AdminRange = '24h'): AdminRange {
  if (raw === undefined || raw === '') return fallback;
  if (!(ADMIN_RANGES as readonly string[]).includes(raw)) fail(400, 'BAD_INPUT', '時間範圍不正確。');
  return raw as AdminRange;
}

export function sinceOf(range: AdminRange, now: number): number | null {
  const ms = RANGE_MS[range];
  return ms === null ? null : now - ms;
}

/** Lower bound for `id >= ?` (empty string = everything). */
export function idFloor(since: number | null): string {
  return since === null ? '' : timePrefix(since);
}

export function rate(num: number, den: number): number | null {
  return den > 0 ? num / den : null;
}

/**
 * Standard error of the ratio estimate R = Σpayout ÷ Σstake from Σp², Σps, Σs² (cents):
 * Var(R) ≈ n/(n−1) · Σ(pᵢ − R·sᵢ)² ÷ (Σs)². `flag` compares R with the advertised RTP.
 */
export function rtpCheck(
  t: { n: number; stake: number; payout: number; pp: number; ps: number; ss: number },
  label: number,
  minRounds = MIN_ROUNDS_FOR_RTP,
): { rtp: number | null; se: number | null; flag: AdminRtpFlag } {
  const rtp = rate(t.payout, t.stake);
  if (rtp === null || t.n < 2) return { rtp, se: null, flag: 'few' };
  const sumD2 = Math.max(0, t.pp - 2 * rtp * t.ps + rtp * rtp * t.ss);
  const se = Math.sqrt((sumD2 * t.n) / (t.n - 1)) / t.stake;
  if (t.n < minRounds) return { rtp, se, flag: 'few' };
  const diff = rtp - label;
  // Exact payouts (se ≈ 0) still count as off when the difference is more than rounding.
  const off = se > 1e-9 ? Math.abs(diff) > 3 * se : Math.abs(diff) > 1e-6;
  return { rtp, se, flag: off ? (diff > 0 ? 'high' : 'low') : 'ok' };
}

const cut2 = (n: number) => Math.floor(n * 100 + 1e-6) / 100;

/** The withdrawal wallet on one network, its address in that network's form ("T…" on TRON); a network that can't be
 *  read in time has usd null and an error. */
async function hotWalletOn(c: C, s: MoneySettings, address: `0x${string}`): Promise<AdminHotWalletNetwork> {
  let tokens: Record<string, string>;
  try {
    tokens = await balancesWithin({ db: c.env.DB, settings: s, chain: c.var.deps.chain(s), now: c.var.deps.now }, address);
  } catch (e) {
    tokens = { error: e instanceof Error ? e.message.slice(0, 160) : 'unavailable' };
  }
  const { error: _e, ...rest } = tokens;
  const error = tokens.error ?? null;
  const usd = error ? null : cut2(s.tokens.reduce((sum, t) => sum + Number(rest[t.symbol] ?? 0), 0));
  return {
    chainId: s.chainId,
    name: s.chainName,
    shortName: s.shortName,
    address: addressOn(s, s.chainId, address),
    nativeSymbol: s.nativeSymbol,
    usd,
    tokens: rest,
    error,
  };
}

/** Balances of the withdrawal wallet (USDT + USDC… as dollars, every network added up); null when money is off or no address is set. */
async function hotWallet(c: C): Promise<{ on: boolean; hot: AdminHotWallet | null }> {
  const settings = moneySettings(c.env);
  if (!settings) return { on: false, hot: null };
  const address = c.env.HOT_WALLET_ADDRESS?.trim();
  if (!address) return { on: true, hot: null };
  const networks = await Promise.all(settings.networks.map((s) => hotWalletOn(c, s, address as `0x${string}`)));
  const read = networks.filter((n) => n.usd !== null);
  const failed = networks.filter((n) => n.error !== null);
  const usd = read.length ? cut2(read.reduce((sum, n) => sum + n.usd!, 0)) : null;
  const error = failed.length === 0 ? null : networks.length === 1 ? failed[0].error : failed.map((n) => `${n.shortName}: ${n.error}`).join(' · ');
  const main = networks.find((n) => n.chainId === settings.chainId) ?? networks[0];
  return { on: true, hot: { address, usd, tokens: main.tokens, error, networks } };
}

export async function adminOverview(c: C): Promise<AdminOverviewResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const range = parseRange(c.req.query('range'));
  const since = sinceOf(range, now);
  const floor = idFloor(since);
  // Cards past their 72 hours are sold back before the liability is counted.
  await sweepExpiredCards(db, now, 200);
  const first = <T>(r: D1Result): T | undefined => r.results[0] as T | undefined;
  const [batch, wallet] = await Promise.all([
    db.batch([
      db.prepare(`SELECT (SELECT COUNT(*) FROM accounts) AS total, (SELECT COUNT(*) FROM accounts WHERE id >= ?) AS fresh`).bind(floor),
      db
        .prepare(
          `SELECT COUNT(DISTINCT account_id) AS active,
             COALESCE(SUM(status = 'settled'), 0) AS settled, COALESCE(SUM(status = 'active'), 0) AS open,
             COALESCE(SUM(CASE WHEN status = 'settled' THEN stake_cents END), 0) AS stake,
             COALESCE(SUM(CASE WHEN status = 'settled' THEN payout_cents END), 0) AS payout
           FROM plays WHERE id >= ?`,
        )
        .bind(floor),
      db.prepare(
        `SELECT COALESCE(SUM(balance_cents), 0) AS total, COALESCE(SUM(CASE WHEN kind = 'wallet' THEN balance_cents END), 0) AS wallets FROM accounts`,
      ),
      db.prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(k.buyback_cents), 0) AS total,
           COALESCE(SUM(CASE WHEN a.kind = 'wallet' THEN k.buyback_cents END), 0) AS wallets
         FROM cards k JOIN accounts a ON a.id = k.account_id WHERE k.status = 'escrow'`,
      ),
      db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS total FROM withdrawals WHERE status IN ('review', 'queued', 'signed', 'sent')`),
      db.prepare(`SELECT value, updated_at FROM admin_flags WHERE key = 'paused'`),
      db.prepare(
        `SELECT (SELECT COALESCE(SUM(amount_cents), 0) FROM deposits WHERE status = 'credited') AS deposited,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE status = 'done') AS withdrawn`,
      ),
    ]),
    hotWallet(c),
  ]);
  const acc = first<{ total: number; fresh: number }>(batch[0]);
  const plays = first<{ active: number; settled: number; open: number; stake: number; payout: number }>(batch[1]);
  const bal = first<{ total: number; wallets: number }>(batch[2]);
  const cards = first<{ n: number; total: number; wallets: number }>(batch[3]);
  const owed = first<{ n: number; total: number }>(batch[4]);
  const flag = first<{ value: string; updated_at: number }>(batch[5]);
  const money = first<{ deposited: number; withdrawn: number }>(batch[6]);
  const p = plays ?? { active: 0, settled: 0, open: 0, stake: 0, payout: 0 };
  const b = bal ?? { total: 0, wallets: 0 };
  const k = cards ?? { n: 0, total: 0, wallets: 0 };
  const w = owed ?? { n: 0, total: 0 };
  const owedCents = b.wallets + w.total + k.wallets;
  const reserve = wallet.hot?.usd ?? null;
  const paused = flag?.value === '1';
  return {
    ok: true,
    generatedAt: now,
    range,
    since,
    mode: isTestnet(c.env) ? 'testnet' : 'mainnet',
    paused,
    pausedAt: paused ? (flag?.updated_at ?? null) : null,
    players: { new: acc?.fresh ?? 0, active: p.active, total: acc?.total ?? 0 },
    rounds: { settled: p.settled, open: p.open },
    stake: usdt(p.stake),
    payout: usdt(p.payout),
    net: usdt(p.stake - p.payout),
    rtp: rate(p.payout, p.stake),
    balances: { total: usdt(b.total), wallets: usdt(b.wallets), guests: usdt(b.total - b.wallets) },
    unsoldCards: { count: k.n, total: usdt(k.total), wallets: usdt(k.wallets) },
    pendingWithdrawals: { count: w.n, total: usdt(w.total) },
    money: wallet.on ? { hot: wallet.hot, deposited: usdt(money?.deposited ?? 0), withdrawn: usdt(money?.withdrawn ?? 0) } : null,
    safety: {
      owed: usdt(owedCents),
      reserve,
      ratio: reserve === null ? null : owedCents > 0 ? reserve / usdt(owedCents) : null,
    },
  };
}

export async function adminSeries(c: C): Promise<AdminSeriesResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const range = parseRange(c.req.query('range'));
  const rawBucket = c.req.query('bucket');
  if (rawBucket && rawBucket !== 'hour' && rawBucket !== 'day') fail(400, 'BAD_INPUT', '統計單位不正確。');
  const bucket: AdminBucket = (rawBucket as AdminBucket | undefined) ?? (range === '24h' ? 'hour' : 'day');
  if (bucket === 'hour' && (range === '30d' || range === 'all')) fail(400, 'BAD_INPUT', '這個範圍請按天看。');
  const size = bucket === 'hour' ? HOUR : DAY;
  const since = sinceOf(range, now);
  const { results } = await db
    .prepare(
      `SELECT (started_at + CAST(?1 AS INTEGER)) / CAST(?2 AS INTEGER) AS b, COUNT(*) AS n, SUM(stake_cents) AS stake, COALESCE(SUM(payout_cents), 0) AS payout
       FROM plays WHERE id >= ?3 AND status = 'settled' GROUP BY b ORDER BY b`,
    )
    .bind(TZ_OFFSET_MS, size, idFloor(since))
    .all<{ b: number; n: number; stake: number; payout: number }>();
  const byBucket = new Map(results.map((r) => [r.b, r]));
  const last = Math.floor((now + TZ_OFFSET_MS) / size);
  const first = since !== null ? Math.floor((since + TZ_OFFSET_MS) / size) : (results[0]?.b ?? last);
  const points: AdminSeriesPoint[] = [];
  // 'all' over a long history: at most ~3 years of days.
  for (let i = Math.max(first, last - 1100); i <= last; i++) {
    const r = byBucket.get(i);
    const stake = r?.stake ?? 0;
    const payout = r?.payout ?? 0;
    points.push({ t: i * size - TZ_OFFSET_MS, rounds: r?.n ?? 0, stake: usdt(stake), payout: usdt(payout), net: usdt(stake - payout) });
  }
  return { ok: true, range, bucket, points };
}

interface GameAgg {
  game: GameId;
  n: number;
  players: number;
  stake: number;
  payout: number;
  pp: number;
  ps: number;
  ss: number;
  maxPayout: number;
  maxMult: number | null;
}

export async function adminGames(c: C): Promise<AdminGamesResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const range = parseRange(c.req.query('range'), 'all');
  const { results } = await db
    .prepare(
      `SELECT game, COUNT(*) AS n, COUNT(DISTINCT account_id) AS players,
         SUM(stake_cents) AS stake, COALESCE(SUM(payout_cents), 0) AS payout,
         TOTAL(1.0 * payout_cents * payout_cents) AS pp, TOTAL(1.0 * payout_cents * stake_cents) AS ps,
         TOTAL(1.0 * stake_cents * stake_cents) AS ss,
         COALESCE(MAX(payout_cents), 0) AS maxPayout, MAX(mult) AS maxMult
       FROM plays WHERE id >= ? AND status = 'settled' GROUP BY game`,
    )
    .bind(idFloor(sinceOf(range, now)))
    .all<GameAgg>();
  const byGame = new Map(results.map((r) => [r.game, r]));
  const games: AdminGameRow[] = GAMES.map((meta) => {
    const r = byGame.get(meta.id);
    const t = r ?? { n: 0, players: 0, stake: 0, payout: 0, pp: 0, ps: 0, ss: 0, maxPayout: 0, maxMult: null };
    const check = rtpCheck(t, meta.rtp);
    return {
      game: meta.id,
      rounds: t.n,
      players: t.players,
      stake: usdt(t.stake),
      payout: usdt(t.payout),
      net: usdt(t.stake - t.payout),
      rtp: check.rtp,
      labelRtp: meta.rtp,
      se: check.se,
      flag: check.flag,
      maxPayout: usdt(t.maxPayout),
      maxMult: t.maxMult,
    };
  });
  return { ok: true, range, minRounds: MIN_ROUNDS_FOR_RTP, games };
}
