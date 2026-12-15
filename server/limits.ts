// Responsible play: 18+ confirmation, limits the player sets on staking and losing, breaks and
// self-exclusion, and the play-time reminder setting (migrations/0007_play_limits.sql).
//
// Enforced on the server for every new stake (a round start, a double or split): playGuards()
// refuses with a clear message first, and returns batch guards so concurrent starts in other
// games can't slip past a limit together. Finishing a round already under way, selling cards
// back and withdrawing always stay possible.
import type { PausePeriod, PlayLimitKey, PlayLimitsDTO, PlayPauseDTO } from '../shared/api-types';
import { PLAY_LIMIT_KEYS, REMINDER_CHOICES } from '../shared/api-types';
import { abortIf } from './db';
import type { C } from './env';
import { fail } from './errors';
import { parseJson, timePrefix, usdt } from './util';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A higher or removed limit applies this long after the change. */
export const RAISE_DELAY_MS = DAY;
/** Self-exclusion "for good": the end of year 9999. */
const FOREVER = 253_402_300_799_000;
const LIMIT_MAX_CENTS = 1_000_000_000;
const LIMIT_MIN_CENTS = 10;

const WINDOW: Record<PlayLimitKey, number> = { wagerDay: DAY, wagerWeek: 7 * DAY, lossDay: DAY, lossWeek: 7 * DAY };
const COLUMN: Record<PlayLimitKey, string> = {
  wagerDay: 'wager_day_cents',
  wagerWeek: 'wager_week_cents',
  lossDay: 'loss_day_cents',
  lossWeek: 'loss_week_cents',
};
const PERIODS: Record<'break' | 'exclude', Partial<Record<PausePeriod, number>>> = {
  break: { '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY },
  exclude: { '6m': 182 * DAY, '1y': 365 * DAY, forever: Infinity },
};

/** Refusals, by limit: still room for a smaller stake / nothing left. */
const OVER: Record<PlayLimitKey, [string, string]> = {
  wagerDay: ['這一局會超過你設定的每日下注上限，24 小時內還能下 {left} USDT。', '你已達到每日下注上限，24 小時內不能再下注。'],
  wagerWeek: ['這一局會超過你設定的每週下注上限，7 天內還能下 {left} USDT。', '你已達到每週下注上限，7 天內不能再下注。'],
  lossDay: ['這一局可能讓你超過每日虧損上限，24 小時內最多還能下 {left} USDT。', '你已達到每日虧損上限，24 小時內不能再下注。'],
  lossWeek: ['這一局可能讓你超過每週虧損上限，7 天內最多還能下 {left} USDT。', '你已達到每週虧損上限，7 天內不能再下注。'],
};

export const LIMIT_MSG = {
  adult: '開始玩之前，請先確認你已年滿 18 歲。',
  onBreak: '你設定的暫停還沒結束，這段時間不能開新局。',
  excluded: '你已選擇自我排除，這段時間不能開新局。',
  amount: '上限金額要在 0.10 到 10,000,000.00 USDT 之間。',
  reminder: '提醒間隔不正確。',
  period: '請選擇暫停多久。',
} as const;

interface LimitsRow {
  account_id: string;
  adult_at: number | null;
  wager_day_cents: number | null;
  wager_week_cents: number | null;
  loss_day_cents: number | null;
  loss_week_cents: number | null;
  pending_json: string | null;
  pending_at: number | null;
  pause_kind: 'break' | 'exclude' | null;
  paused_until: number | null;
  reminder_minutes: number;
}

type Cents = Record<PlayLimitKey, number | null>;
type Pending = Partial<Cents>;

interface State {
  adult: boolean;
  limits: Cents;
  pending: { limits: Pending; at: number } | null;
  pause: PlayPauseDTO | null;
  reminderMinutes: number;
}

const NO_LIMITS: Cents = { wagerDay: null, wagerWeek: null, lossDay: null, lossWeek: null };

async function loadRow(db: D1Database, accountId: string): Promise<LimitsRow | null> {
  return db.prepare(`SELECT * FROM play_limits WHERE account_id = ?`).bind(accountId).first<LimitsRow>();
}

/** The settings in force at `now` (pending changes whose time has come are applied). */
export function stateOf(row: LimitsRow | null, now: number): State {
  if (!row) return { adult: false, limits: { ...NO_LIMITS }, pending: null, pause: null, reminderMinutes: 60 };
  const limits = Object.fromEntries(PLAY_LIMIT_KEYS.map((k) => [k, row[COLUMN[k] as keyof LimitsRow] as number | null])) as Cents;
  let pending: State['pending'] = null;
  const values = parseJson<Pending | null>(row.pending_json, null);
  if (values && row.pending_at !== null) {
    if (row.pending_at <= now) Object.assign(limits, values);
    else pending = { limits: values, at: row.pending_at };
  }
  const pause: PlayPauseDTO | null =
    row.pause_kind && row.paused_until !== null && row.paused_until > now
      ? { kind: row.pause_kind, until: row.paused_until, forever: row.paused_until >= FOREVER }
      : null;
  return { adult: row.adult_at !== null, limits, pending, pause, reminderMinutes: row.reminder_minutes };
}

/** What the account summary carries (GET /api/me). */
export async function playSummary(db: D1Database, accountId: string, now: number): Promise<{ adult: boolean; reminderMinutes: number; pause: PlayPauseDTO | null }> {
  const s = stateOf(await loadRow(db, accountId), now);
  return { adult: s.adult, reminderMinutes: s.reminderMinutes, pause: s.pause };
}

/** Staked and lost (staked − paid out; active rounds count as lost) per window, in cents. */
async function usage(db: D1Database, accountId: string, now: number): Promise<Record<PlayLimitKey, number>> {
  const day = timePrefix(now - DAY);
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN id >= ? THEN stake_cents END), 0) AS wager_day,
              COALESCE(SUM(stake_cents), 0) AS wager_week,
              COALESCE(SUM(CASE WHEN id >= ? THEN stake_cents - COALESCE(payout_cents, 0) END), 0) AS loss_day,
              COALESCE(SUM(stake_cents - COALESCE(payout_cents, 0)), 0) AS loss_week
       FROM plays WHERE account_id = ? AND id >= ?`,
    )
    .bind(day, day, accountId, timePrefix(now - 7 * DAY))
    .first<{ wager_day: number; wager_week: number; loss_day: number; loss_week: number }>();
  return { wagerDay: r?.wager_day ?? 0, wagerWeek: r?.wager_week ?? 0, lossDay: r?.loss_day ?? 0, lossWeek: r?.loss_week ?? 0 };
}

/** SQL for the window total of a limit (binds: accountId, window start prefix). */
function usageSql(key: PlayLimitKey): string {
  const sum = key.startsWith('wager') ? 'stake_cents' : 'stake_cents - COALESCE(payout_cents, 0)';
  return `(SELECT COALESCE(SUM(${sum}), 0) FROM plays WHERE account_id = ? AND id >= ?)`;
}

function money(cents: number): string {
  return (Math.max(0, cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Before a new stake of `stakeCents` (a round start or the extra of a double/split): refuse when the
 *  player hasn't confirmed 18+, is on a break or excluded, or would go over a limit. Returns batch
 *  guards that re-check the limits inside the stake's own batch. */
export async function playGuards(c: C, accountId: string, stakeCents: number): Promise<D1PreparedStatement[]> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const s = stateOf(await loadRow(db, accountId), now);
  if (!s.adult) fail(403, 'AGE_REQUIRED', LIMIT_MSG.adult);
  if (s.pause) fail(403, 'SELF_PAUSED', s.pause.kind === 'exclude' ? LIMIT_MSG.excluded : LIMIT_MSG.onBreak, { pause: s.pause });
  const keys = PLAY_LIMIT_KEYS.filter((k) => s.limits[k] !== null);
  if (keys.length === 0) return [];
  const used = await usage(db, accountId, now);
  for (const k of keys) {
    const left = (s.limits[k] as number) - Math.max(0, used[k]);
    if (stakeCents > left) {
      const [room, none] = OVER[k];
      const leftCents = Math.max(0, left);
      fail(403, 'PLAY_LIMIT', leftCents >= LIMIT_MIN_CENTS ? room : none, { limit: k, left: usdt(leftCents) }, { left: money(leftCents) });
    }
  }
  // Loss can be negative (ahead in the window); a limit is on what is at risk from here, so it never goes below 0.
  const cond = keys.map((k) => `MAX(${usageSql(k)}, 0) + ? > ?`).join(' OR ');
  const binds = keys.flatMap((k) => [accountId, timePrefix(now - WINDOW[k]), stakeCents, s.limits[k]]);
  return [abortIf(db, cond, ...binds)];
}

// ---------- settings ----------

export async function limitsDto(c: C, accountId: string): Promise<PlayLimitsDTO> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const [s, used] = await Promise.all([loadRow(db, accountId).then((r) => stateOf(r, now)), usage(db, accountId, now)]);
  const toUsdt = (v: number | null) => (v === null ? null : usdt(v));
  return {
    adult: s.adult,
    limits: Object.fromEntries(PLAY_LIMIT_KEYS.map((k) => [k, toUsdt(s.limits[k])])) as PlayLimitsDTO['limits'],
    pending: s.pending && {
      at: s.pending.at,
      limits: Object.fromEntries(Object.entries(s.pending.limits).map(([k, v]) => [k, toUsdt(v ?? null)])),
    },
    used: Object.fromEntries(PLAY_LIMIT_KEYS.map((k) => [k, usdt(used[k])])) as PlayLimitsDTO['used'],
    pause: s.pause,
    reminderMinutes: s.reminderMinutes,
  };
}

function ensureRow(db: D1Database, accountId: string, now: number): D1PreparedStatement {
  return db.prepare(`INSERT INTO play_limits (account_id, updated_at) VALUES (?, ?) ON CONFLICT (account_id) DO NOTHING`).bind(accountId, now);
}

/** 18+ confirmed (the first time is kept). One upsert: a new player's row costs 2 rows written, not 3. */
export async function confirmAdult(c: C, accountId: string): Promise<void> {
  const now = c.var.deps.now();
  await c.env.DB
    .prepare(
      `INSERT INTO play_limits (account_id, adult_at, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET adult_at = COALESCE(play_limits.adult_at, excluded.adult_at), updated_at = excluded.updated_at`,
    )
    .bind(accountId, now, now)
    .run();
}

function parseLimit(raw: unknown): number | null {
  if (raw === null) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) fail(400, 'BAD_INPUT', LIMIT_MSG.amount);
  const cents = Math.round(raw * 100);
  if (Math.abs(raw * 100 - cents) > 1e-6 || cents < LIMIT_MIN_CENTS || cents > LIMIT_MAX_CENTS) fail(400, 'BAD_INPUT', LIMIT_MSG.amount);
  return cents;
}

/** Lower (or first) limits apply now; higher or removed ones wait RAISE_DELAY_MS. A new lower value
 *  also cancels that limit's pending raise. */
export async function setLimits(c: C, accountId: string, body: Record<string, unknown>): Promise<void> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const changes: Pending = {};
  for (const k of PLAY_LIMIT_KEYS) if (k in body) changes[k] = parseLimit(body[k]);
  let reminder: number | undefined;
  if ('reminderMinutes' in body) {
    const m = body.reminderMinutes;
    if (typeof m !== 'number' || !REMINDER_CHOICES.includes(m)) fail(400, 'BAD_INPUT', LIMIT_MSG.reminder);
    reminder = m;
  }
  const row = await loadRow(db, accountId);
  const s = stateOf(row, now);
  const limits = { ...s.limits };
  const pending: Pending = { ...(s.pending?.limits ?? {}) };
  let pendingAt = s.pending?.at ?? null;
  for (const k of PLAY_LIMIT_KEYS) {
    if (!(k in changes)) continue;
    const next = changes[k] as number | null;
    const cur = limits[k];
    if (next !== null && (cur === null || next <= cur)) {
      limits[k] = next;
      delete pending[k];
    } else if (next !== cur) {
      pending[k] = next;
      pendingAt = now + RAISE_DELAY_MS;
    } else delete pending[k];
  }
  const hasPending = Object.keys(pending).length > 0;
  const sets = PLAY_LIMIT_KEYS.map((k) => `${COLUMN[k]} = ?`).join(', ');
  await db.batch([
    ensureRow(db, accountId, now),
    db
      .prepare(`UPDATE play_limits SET ${sets}, pending_json = ?, pending_at = ?, reminder_minutes = COALESCE(?, reminder_minutes), updated_at = ? WHERE account_id = ?`)
      .bind(...PLAY_LIMIT_KEYS.map((k) => limits[k]), hasPending ? JSON.stringify(pending) : null, hasPending ? pendingAt : null, reminder ?? null, now, accountId),
  ]);
}

/** Start a break or self-exclusion. It only ever extends: a shorter one than what is in force is ignored,
 *  and a break never replaces a self-exclusion. */
export async function pauseSelf(c: C, accountId: string, body: Record<string, unknown>): Promise<void> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const kind = body.kind;
  if (kind !== 'break' && kind !== 'exclude') fail(400, 'BAD_INPUT', LIMIT_MSG.period);
  const ms = typeof body.period === 'string' ? PERIODS[kind][body.period as PausePeriod] : undefined;
  if (ms === undefined) fail(400, 'BAD_INPUT', LIMIT_MSG.period);
  const until = ms === Infinity ? FOREVER : now + ms;
  await db.batch([
    ensureRow(db, accountId, now),
    db
      .prepare(
        `UPDATE play_limits SET
           pause_kind = CASE WHEN pause_kind = 'exclude' AND paused_until > ? AND ? = 'break' THEN pause_kind ELSE ? END,
           paused_at = CASE WHEN paused_until IS NULL OR paused_until <= ? THEN ? ELSE paused_at END,
           paused_until = MAX(COALESCE(paused_until, 0), ?),
           updated_at = ?
         WHERE account_id = ?`,
      )
      .bind(now, kind, kind, now, now, until, now, accountId),
  ]);
}
