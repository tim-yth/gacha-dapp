// Operator dashboard: players, one player's file, and the live round feed (GET /api/admin/*).
import type {
  AdminChain, AdminLimits, AdminPlayerDetailResponse, AdminPlayerRow, AdminPlayerSort, AdminPlayersResponse, AdminPlayRow, AdminPlaysResponse,
  AdminWithdrawalRow,
} from '../shared/admin-types';
import { ADMIN_PLAYER_SORTS, BIG_WIN } from '../shared/admin-types';
import type { GameId } from '../shared/catalog';
import { isGameId } from '../shared/catalog';
import { sweepExpiredCards } from './cards';
import type { C } from './env';
import { fail } from './errors';
import { stateOf } from './limits';
import { moneySettings } from './money/config';
import type { MoneySettings } from './money/config';
import { addressOn, adminChain, knownChain } from './money/report';
import { timePrefix, usdt } from './util';

const PAGE = 50;
/** "Recent activity" looks at the players of the latest this-many rounds. */
const RECENT_WINDOW = 20_000;

/** Epoch ms from the time prefix of a time-sortable id (server/util.ts newId). */
export function idTime(id: string | null | undefined): number | null {
  if (!id) return null;
  const ms = parseInt(id.slice(0, 9), 36);
  return Number.isFinite(ms) ? ms : null;
}

interface PlayerSql {
  id: string;
  kind: 'guest' | 'wallet';
  address: string | null;
  display_name: string;
  balance_cents: number;
  wagered_cents: number;
  returned_cents: number;
  plays: number;
  wins: number;
  country: string | null;
  created_at: number;
  last_play: string | null;
  pause_kind: 'break' | 'exclude' | null;
  paused_until: number | null;
}

const PLAYER_COLS = `a.id, a.kind, a.address, a.display_name, a.balance_cents, a.wagered_cents, a.returned_cents, a.plays, a.wins,
  a.country, a.created_at, pl.pause_kind, pl.paused_until`;

function playerRow(r: PlayerSql, now: number): AdminPlayerRow {
  return {
    id: r.id,
    kind: r.kind,
    name: r.display_name,
    address: r.address,
    balance: usdt(r.balance_cents),
    wagered: usdt(r.wagered_cents),
    returned: usdt(r.returned_cents),
    net: usdt(r.returned_cents - r.wagered_cents),
    plays: r.plays,
    wins: r.wins,
    country: r.country,
    createdAt: r.created_at,
    lastPlayAt: idTime(r.last_play),
    pause: r.pause_kind && r.paused_until !== null && r.paused_until > now ? r.pause_kind : null,
  };
}

interface PlaySql {
  id: string;
  account_id: string;
  display_name: string;
  game: GameId;
  stake_cents: number;
  payout_cents: number | null;
  mult: number | null;
  status: 'active' | 'settled';
  summary: string | null;
  started_at: number;
  settled_at: number | null;
}

export function isBigWin(payoutCents: number | null, mult: number | null): boolean {
  return payoutCents !== null && payoutCents > 0 && ((mult ?? 0) >= BIG_WIN.mult || payoutCents >= BIG_WIN.payout * 100);
}

function playRow(r: PlaySql): AdminPlayRow {
  return {
    id: r.id,
    accountId: r.account_id,
    player: r.display_name,
    game: r.game,
    stake: usdt(r.stake_cents),
    payout: r.payout_cents === null ? null : usdt(r.payout_cents),
    mult: r.mult,
    status: r.status,
    summary: r.summary,
    startedAt: r.started_at,
    settledAt: r.settled_at,
    big: r.status === 'settled' && isBigWin(r.payout_cents, r.mult),
  };
}

function parseOffset(raw: string | undefined): number {
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000) fail(400, 'BAD_INPUT', '頁碼不正確。');
  return n;
}

export async function adminPlayers(c: C): Promise<AdminPlayersResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const sortRaw = c.req.query('sort') || 'recent';
  if (!(ADMIN_PLAYER_SORTS as readonly string[]).includes(sortRaw)) fail(400, 'BAD_INPUT', '排序方式不正確。');
  const sort = sortRaw as AdminPlayerSort;
  const q = (c.req.query('q') ?? '').trim().slice(0, 100) || null;
  const offset = parseOffset(c.req.query('cursor'));
  const binds: unknown[] = [];
  let where = '';
  if (q) {
    // Exact id, or part of the address / name / id (LIKE is case-insensitive for ASCII).
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    where = `WHERE (a.id = ? OR a.address LIKE ? ESCAPE '\\' OR a.display_name LIKE ? ESCAPE '\\' OR a.id LIKE ? ESCAPE '\\')`;
    binds.push(q, like, like, like);
  }
  let sql: string;
  if (sort === 'recent') {
    sql = `SELECT ${PLAYER_COLS}, r.last AS last_play
      FROM (SELECT account_id, MAX(id) AS last FROM (SELECT account_id, id FROM plays ORDER BY id DESC LIMIT ${RECENT_WINDOW}) GROUP BY account_id) r
      JOIN accounts a ON a.id = r.account_id LEFT JOIN play_limits pl ON pl.account_id = a.id
      ${where} ORDER BY r.last DESC LIMIT ? OFFSET ?`;
  } else {
    const order = sort === 'wagered' ? 'a.wagered_cents DESC, a.id DESC' : sort === 'net' ? '(a.returned_cents - a.wagered_cents) DESC, a.id DESC' : 'a.id DESC';
    sql = `SELECT ${PLAYER_COLS}, (SELECT MAX(p.id) FROM plays p WHERE p.account_id = a.id) AS last_play
      FROM accounts a LEFT JOIN play_limits pl ON pl.account_id = a.id
      ${where} ORDER BY ${order} LIMIT ? OFFSET ?`;
  }
  const { results } = await db.prepare(sql).bind(...binds, PAGE + 1, offset).all<PlayerSql>();
  return {
    ok: true,
    sort,
    q,
    players: results.slice(0, PAGE).map((r) => playerRow(r, now)),
    nextCursor: results.length > PAGE ? String(offset + PAGE) : null,
  };
}

export async function adminPlays(c: C): Promise<AdminPlaysResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const filter = c.req.query('filter') === 'big' ? 'big' : 'all';
  const game = c.req.query('game') || undefined;
  if (game !== undefined && !isGameId(game)) fail(400, 'BAD_INPUT', '沒有這款遊戲。');
  const cursor = c.req.query('cursor') || null;
  if (cursor !== null && cursor.length > 64) fail(400, 'BAD_INPUT', '頁碼不正確。');
  const where: string[] = [];
  const binds: unknown[] = [];
  if (cursor) {
    where.push('p.id < ?');
    binds.push(cursor);
  }
  if (game) {
    where.push('p.game = ?');
    binds.push(game);
  }
  if (filter === 'big') {
    // Bounded to the last 30 days so a quiet stretch doesn't scan the whole table.
    where.push(`p.id >= ? AND p.status = 'settled' AND p.payout_cents > 0 AND (p.mult >= ? OR p.payout_cents >= ?)`);
    binds.push(timePrefix(now - 30 * 86_400_000), BIG_WIN.mult, BIG_WIN.payout * 100);
  }
  const { results } = await db
    .prepare(
      `SELECT p.id, p.account_id, a.display_name, p.game, p.stake_cents, p.payout_cents, p.mult, p.status, p.summary, p.started_at, p.settled_at
       FROM plays p JOIN accounts a ON a.id = p.account_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.id DESC LIMIT ?`,
    )
    .bind(...binds, PAGE + 1)
    .all<PlaySql>();
  const page = results.slice(0, PAGE);
  return { ok: true, filter, plays: page.map(playRow), nextCursor: results.length > PAGE ? page[page.length - 1].id : null };
}

type LimitsRow = NonNullable<Parameters<typeof stateOf>[0]>;

function limitsOf(row: LimitsRow | null, now: number): AdminLimits | null {
  if (!row) return null;
  const s = stateOf(row, now);
  const u = (v: number | null | undefined) => (v === null || v === undefined ? null : usdt(v));
  let pending: AdminLimits['pending'] = null;
  if (s.pending) {
    pending = { at: s.pending.at };
    for (const [k, v] of Object.entries(s.pending.limits)) (pending as Record<string, number | null>)[k] = u(v);
  }
  return {
    adultAt: row.adult_at,
    wagerDay: u(s.limits.wagerDay),
    wagerWeek: u(s.limits.wagerWeek),
    lossDay: u(s.limits.lossDay),
    lossWeek: u(s.limits.lossWeek),
    pending,
    pause: s.pause,
    reminderMinutes: s.reminderMinutes,
  };
}

interface WithdrawalSql {
  id: string;
  account_id: string;
  chain_id: number;
  token: string;
  amount_cents: number;
  to_address: string;
  status: string;
  reason: string | null;
  tx_hash: string | null;
  created_at: number;
}

/** `settings` (money settings, null when off) shows the address in the row's network's form ("T…" on TRON). */
export function withdrawalRow(w: WithdrawalSql, settings: MoneySettings | null = null): AdminWithdrawalRow {
  return {
    id: w.id,
    accountId: w.account_id,
    chainId: w.chain_id,
    token: w.token,
    amount: usdt(w.amount_cents),
    toAddress: addressOn(settings, w.chain_id, w.to_address),
    status: w.status,
    reason: w.reason,
    txHash: w.tx_hash,
    createdAt: w.created_at,
  };
}

export async function adminPlayer(c: C): Promise<AdminPlayerDetailResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const id = c.req.param('id') ?? '';
  if (!id || id.length > 64) fail(404, 'NOT_FOUND', '找不到這位玩家。');
  await sweepExpiredCards(db, now, 50);
  const day = timePrefix(now - 86_400_000);
  const week = timePrefix(now - 7 * 86_400_000);
  const [acct, limits, cards, plays, ledger, deposits, withdrawals, totals, recent] = await db.batch([
    db
      .prepare(`SELECT ${PLAYER_COLS}, (SELECT MAX(p.id) FROM plays p WHERE p.account_id = a.id) AS last_play
         FROM accounts a LEFT JOIN play_limits pl ON pl.account_id = a.id WHERE a.id = ?`)
      .bind(id),
    db.prepare(`SELECT * FROM play_limits WHERE account_id = ?`).bind(id),
    db.prepare(`SELECT status, COUNT(*) AS n, COALESCE(SUM(buyback_cents), 0) AS cents FROM cards WHERE account_id = ? GROUP BY status`).bind(id),
    db
      .prepare(
        `SELECT p.id, p.account_id, a.display_name, p.game, p.stake_cents, p.payout_cents, p.mult, p.status, p.summary, p.started_at, p.settled_at
         FROM plays p JOIN accounts a ON a.id = p.account_id WHERE p.account_id = ? ORDER BY p.id DESC LIMIT 30`,
      )
      .bind(id),
    db
      .prepare(`SELECT id, kind, amount_cents, balance_after_cents, ref, created_at FROM ledger WHERE account_id = ? ORDER BY rowid DESC LIMIT 50`)
      .bind(id),
    db
      .prepare(`SELECT id, chain_id, token, amount_cents, from_address, tx_hash, status, created_at FROM deposits WHERE account_id = ? ORDER BY created_at DESC LIMIT 20`)
      .bind(id),
    db
      .prepare(
        `SELECT id, account_id, chain_id, token, amount_cents, to_address, status, reason, tx_hash, created_at FROM withdrawals
         WHERE account_id = ? ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT (SELECT COALESCE(SUM(amount_cents), 0) FROM deposits WHERE account_id = ?1 AND status = 'credited') AS deposited,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE account_id = ?1 AND status = 'done') AS withdrawn,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE account_id = ?1 AND status IN ('review', 'queued', 'signed', 'sent')) AS pending`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN id >= ?2 THEN stake_cents END), 0) AS wagerDay,
           COALESCE(SUM(CASE WHEN id >= ?2 AND status = 'settled' THEN stake_cents - payout_cents END), 0) AS lossDay,
           COALESCE(SUM(stake_cents), 0) AS wagerWeek,
           COALESCE(SUM(CASE WHEN status = 'settled' THEN stake_cents - payout_cents END), 0) AS lossWeek
         FROM plays WHERE account_id = ?1 AND id >= ?3`,
      )
      .bind(id, day, week),
  ]);
  const a = acct.results[0] as PlayerSql | undefined;
  if (!a) fail(404, 'NOT_FOUND', '找不到這位玩家。');
  const byStatus = new Map((cards.results as { status: string; n: number; cents: number }[]).map((r) => [r.status, r]));
  const t = totals.results[0] as { deposited: number; withdrawn: number; pending: number };
  const r = recent.results[0] as { wagerDay: number; lossDay: number; wagerWeek: number; lossWeek: number };
  type DepositSql = { id: string; chain_id: number; token: string; amount_cents: number; from_address: string; tx_hash: string; status: string; created_at: number };
  const depositRows = deposits.results as DepositSql[];
  const withdrawalRows = withdrawals.results as WithdrawalSql[];
  // Every network set up now, plus the ones these rows are on (a network taken out again still links right).
  const settings = moneySettings(c.env);
  const chains: Record<number, AdminChain> = {};
  for (const s of settings?.networks ?? []) chains[s.chainId] = adminChain(s);
  for (const id of [...depositRows, ...withdrawalRows].map((x) => x.chain_id)) {
    const known = chains[id] ?? knownChain(settings, id);
    if (known) chains[id] = known;
  }
  return {
    ok: true,
    player: playerRow(a, now),
    cards: {
      unsold: byStatus.get('escrow')?.n ?? 0,
      unsoldTotal: usdt(byStatus.get('escrow')?.cents ?? 0),
      sold: byStatus.get('sold')?.n ?? 0,
      soldTotal: usdt(byStatus.get('sold')?.cents ?? 0),
      kept: (byStatus.get('kept')?.n ?? 0) + (byStatus.get('expired')?.n ?? 0),
    },
    recent: { wagerDay: usdt(r.wagerDay), lossDay: usdt(r.lossDay), wagerWeek: usdt(r.wagerWeek), lossWeek: usdt(r.lossWeek) },
    limits: limitsOf((limits.results[0] as LimitsRow | undefined) ?? null, now),
    money: { deposited: usdt(t.deposited), withdrawn: usdt(t.withdrawn), pending: usdt(t.pending) },
    plays: (plays.results as PlaySql[]).map(playRow),
    ledger: (ledger.results as { id: string; kind: string; amount_cents: number; balance_after_cents: number; ref: string | null; created_at: number }[]).map(
      (l) => ({ id: l.id, kind: l.kind, amount: usdt(l.amount_cents), balanceAfter: usdt(l.balance_after_cents), ref: l.ref, createdAt: l.created_at }),
    ),
    deposits: depositRows.map((d) => ({
      id: d.id,
      chainId: d.chain_id,
      token: d.token,
      amount: usdt(d.amount_cents),
      from: addressOn(settings, d.chain_id, d.from_address),
      txHash: d.tx_hash,
      status: d.status,
      createdAt: d.created_at,
    })),
    withdrawals: withdrawalRows.map((w) => withdrawalRow(w, settings)),
    explorer: settings?.explorer ?? null,
    mainChainId: settings?.chainId ?? null,
    chains,
  };
}
