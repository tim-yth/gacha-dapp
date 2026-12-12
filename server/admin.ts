// Operator endpoints (header x-admin-key = ADMIN_KEY secret): report and pause switch.
// Every write goes to audit_logs.
import type { AdminGameReport, AdminPayouts, AdminReportResponse } from '../shared/api-types';
import { GAME_IDS } from '../shared/catalog';
import type { GameId } from '../shared/catalog';
import { sweepExpiredCards } from './cards';
import { isPaused, isTestnet } from './config';
import { adminEmails, firebaseProjectId, GoogleTokenError, verifyFirebaseIdToken } from './google';
import type { C } from './env';
import { fail } from './errors';
import { enforce } from './ratelimit';
import { clientIp } from './session';
import { sha256Hex, usdt } from './util';

/** Wrong keys allowed per IP and window; after that the IP is refused (even with the right key) until the window ends. */
export const ADMIN_KEY_FAILS = { limit: 10, windowMs: 10 * 60_000 } as const;
const ADMIN_LOCKED = '登入失敗太多次，請 10 分鐘後再試。';

/** Who got in: the operator's Google email, or 'key' (header x-admin-key, for scripts). */
export type AdminWho = { via: 'google'; email: string } | { via: 'key' };

/** Operator check: a Google sign-in (Authorization: Bearer <Firebase ID token>) by an email in
 *  ADMIN_EMAILS, or the ADMIN_KEY header. Misses of either kind count toward the IP lockout. */
export async function requireAdmin(c: C): Promise<AdminWho> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const ip = clientIp(c);
  const bucket = Math.floor(now / ADMIN_KEY_FAILS.windowMs);
  const fails = await db
    .prepare(`SELECT count FROM rate_counters WHERE key = ?`)
    .bind(`admin-key:${ip}:${bucket}`)
    .first<{ count: number }>();
  if ((fails?.count ?? 0) >= ADMIN_KEY_FAILS.limit) fail(429, 'RATE_LIMITED', ADMIN_LOCKED);

  const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
  if (bearer) {
    const who = await verifyFirebaseIdToken(bearer, firebaseProjectId(c.env), now, c.var.deps.googleKeys).catch((e) => {
      if (e instanceof GoogleTokenError) return null;
      throw e;
    });
    if (who?.email && who.emailVerified && adminEmails(c.env).has(who.email)) return { via: 'google', email: who.email };
    await enforce(db, 'admin-key', ip, ADMIN_KEY_FAILS, now, ADMIN_LOCKED);
    // A valid Google sign-in by someone else: say so plainly (the dashboard shows it).
    if (who) fail(403, 'FORBIDDEN', '這個 Google 帳號沒有管理權限。');
    fail(403, 'FORBIDDEN', '沒有權限。');
  }

  const expected = c.env.ADMIN_KEY ?? '';
  const given = c.req.header('x-admin-key') ?? '';
  // Compare digests so timing doesn't depend on where the strings differ.
  const a = sha256Hex(`admin:${given}`);
  const b = sha256Hex(`admin:${expected}`);
  let diff = expected.length >= 16 && given.length > 0 ? 0 : 1;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  if (diff === 0) return { via: 'key' };
  // Counts this miss; the one that goes over the limit is already refused.
  await enforce(db, 'admin-key', ip, ADMIN_KEY_FAILS, now, ADMIN_LOCKED);
  fail(403, 'FORBIDDEN', '沒有權限。');
}

function rate(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 10_000) / 10_000 : null;
}

interface Totals {
  rounds: number;
  active: number;
  turnover: number;
  settledTurnover: number;
  minted: number;
  sold: number;
  escrow: number;
  kept: number;
  expired: number;
}

const empty = (): Totals => ({ rounds: 0, active: 0, turnover: 0, settledTurnover: 0, minted: 0, sold: 0, escrow: 0, kept: 0, expired: 0 });

function payouts(t: Totals): AdminPayouts {
  return { minted: usdt(t.minted), realised: usdt(t.sold), pending: usdt(t.escrow), kept: usdt(t.kept), expired: usdt(t.expired) };
}

export async function adminReport(c: C): Promise<AdminReportResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  await sweepExpiredCards(db, now, 1000);
  const [players, plays, cards] = await db.batch([
    db.prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(kind = 'guest'), 0) AS guests, COALESCE(SUM(kind = 'wallet'), 0) AS wallets FROM accounts`,
    ),
    db.prepare(`SELECT game, status, COUNT(*) AS n, COALESCE(SUM(stake_cents), 0) AS stake FROM plays GROUP BY game, status`),
    db.prepare(`SELECT game, status, COUNT(*) AS n, COALESCE(SUM(buyback_cents), 0) AS cents FROM cards GROUP BY game, status`),
  ]);
  const perGame = new Map<GameId, Totals>(GAME_IDS.map((g) => [g, empty()]));
  const all = empty();
  for (const r of plays.results as { game: GameId; status: string; n: number; stake: number }[]) {
    for (const t of [perGame.get(r.game) ?? empty(), all]) {
      t.turnover += r.stake;
      if (r.status === 'settled') {
        t.rounds += r.n;
        t.settledTurnover += r.stake;
      } else t.active += r.n;
    }
  }
  for (const r of cards.results as { game: GameId; status: string; n: number; cents: number }[]) {
    for (const t of [perGame.get(r.game) ?? empty(), all]) {
      t.minted += r.cents;
      if (r.status === 'sold') t.sold += r.cents;
      else if (r.status === 'escrow') t.escrow += r.cents;
      else if (r.status === 'kept') t.kept += r.cents;
      else if (r.status === 'expired') t.expired += r.cents;
    }
  }
  const p = players.results[0] as { total: number; guests: number; wallets: number };
  const games: AdminGameReport[] = [...perGame.entries()]
    .filter(([, t]) => t.turnover > 0)
    .map(([game, t]) => ({
      game,
      rounds: t.rounds,
      turnover: usdt(t.turnover),
      payouts: payouts(t),
      rtp: rate(t.minted, t.settledTurnover),
      realisedRtp: rate(t.sold, t.settledTurnover),
    }));
  return {
    ok: true,
    generatedAt: now,
    mode: isTestnet(c.env) ? 'testnet' : 'mainnet',
    paused: await isPaused(db),
    players: { total: p.total, guests: p.guests, wallets: p.wallets },
    rounds: { settled: all.rounds, active: all.active },
    turnover: usdt(all.turnover),
    payouts: payouts(all),
    rtp: rate(all.minted, all.settledTurnover),
    realisedRtp: rate(all.sold, all.settledTurnover),
    pendingLiability: usdt(all.escrow),
    games,
  };
}

export async function setPaused(c: C, body: Record<string, unknown>): Promise<{ ok: true; paused: boolean }> {
  if (typeof body.paused !== 'boolean') fail(400, 'BAD_INPUT', 'paused 要是 true 或 false。');
  const db = c.env.DB;
  const now = c.var.deps.now();
  const before = await isPaused(db);
  await db.batch([
    db
      .prepare(
        `INSERT INTO admin_flags (key, value, updated_at) VALUES ('paused', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .bind(body.paused ? '1' : '0', now),
    db
      .prepare(`INSERT INTO audit_logs (actor, action, detail_json, ip, created_at) VALUES ('admin', 'pause', ?, ?, ?)`)
      .bind(JSON.stringify({ before, after: body.paused }), clientIp(c), now),
  ]);
  return { ok: true, paused: body.paused };
}

/** Operator decisions made from the dashboard (the Telegram buttons log as actor 'telegram'). A failed write never fails the action. */
export async function adminAudit(c: C, action: string, detail: Record<string, unknown>): Promise<void> {
  await c.env.DB
    .prepare(`INSERT INTO audit_logs (actor, action, detail_json, ip, created_at) VALUES ('admin', ?, ?, ?, ?)`)
    .bind(action, JSON.stringify(detail), clientIp(c), c.var.deps.now())
    .run()
    .catch((e) => console.error('[admin] audit', e instanceof Error ? e.message : e));
}
