// Cookie sessions (sb_session) and guest accounts.
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { isTestnet, LIMITS } from './config';
import type { AccountRow } from './db';
import { ledgerInsert } from './db';
import type { C } from './env';
import { fail, MSG } from './errors';
import { countryOf, geoMode } from './geo';
import { enforce } from './ratelimit';
import { insertSeed } from './seeds';
import { guestName, newId, randomToken, sha256Hex } from './util';

export const SESSION_COOKIE = 'sb_session';

export interface Session {
  account: AccountRow;
  tokenHash: string;
  expiresAt: number;
}

/** Plain-http local/LAN dev: browsers drop Secure cookies there, so omit the flag. */
function isLocalHttp(c: C): boolean {
  const url = new URL(c.req.url);
  if (url.protocol !== 'http:') return false;
  const h = url.hostname.replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '::1' ||
    /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

function cookieOptions(c: C) {
  return { httpOnly: true, secure: !isLocalHttp(c), sameSite: 'Lax' as const, path: '/' };
}

export function setSessionCookie(c: C, token: string, expiresAt: number, now: number): void {
  setCookie(c, SESSION_COOKIE, token, {
    ...cookieOptions(c),
    maxAge: Math.max(0, Math.floor((expiresAt - now) / 1000)),
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(c: C): void {
  deleteCookie(c, SESSION_COOKIE, cookieOptions(c));
  c.set('session', null);
}

export function clientIp(c: C): string {
  return c.req.header('cf-connecting-ip') ?? 'local';
}

/** Session of the request's cookie (cached per request), or null. */
export async function findSession(c: C): Promise<Session | null> {
  const cached = c.get('session');
  if (cached !== undefined) return cached;
  let session: Session | null = null;
  const token = getCookie(c, SESSION_COOKIE);
  if (token && /^[0-9a-f]{64}$/.test(token)) {
    const tokenHash = sha256Hex(token);
    const row = await c.env.DB.prepare(
      `SELECT a.*, s.expires_at AS session_expires_at FROM sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
      .bind(tokenHash, c.var.deps.now())
      .first<AccountRow & { session_expires_at: number }>();
    if (row) {
      const { session_expires_at: expiresAt, ...account } = row;
      session = { account, tokenHash, expiresAt };
    }
  }
  c.set('session', session);
  return session;
}

export async function requireAccount(c: C): Promise<AccountRow> {
  const session = await findSession(c);
  if (!session) fail(401, 'NO_SESSION', MSG.noSession);
  return session.account;
}

/** Sliding expiry: once less than half the lifetime is left, extend it and re-send the cookie. */
export async function renewSession(c: C, session: Session): Promise<void> {
  const now = c.var.deps.now();
  if (session.expiresAt - now > LIMITS.sessionMs / 2) return;
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return;
  const expiresAt = now + LIMITS.sessionMs;
  await c.env.DB.prepare(`UPDATE sessions SET expires_at = ? WHERE token_hash = ?`).bind(expiresAt, session.tokenHash).run();
  session.expiresAt = expiresAt;
  setSessionCookie(c, token, expiresAt, now);
}

/** New session row + cookie for an existing account (statement runs in the caller's batch). */
export function newSessionFor(c: C, accountIdSql: { sql: string; binds: unknown[] }, now: number) {
  const token = randomToken();
  const tokenHash = sha256Hex(token);
  const expiresAt = now + LIMITS.sessionMs;
  const statement = c.env.DB.prepare(
    `INSERT INTO sessions (token_hash, account_id, created_at, expires_at) SELECT ?, (${accountIdSql.sql}), ?, ?`,
  ).bind(tokenHash, ...accountIdSql.binds, now, expiresAt);
  return {
    statement,
    commit(account: AccountRow) {
      setSessionCookie(c, token, expiresAt, now);
      c.set('session', { account, tokenHash, expiresAt });
    },
  };
}

/** Create a guest account (starting grant on testnet, seed pair, session cookie). */
export async function createGuestSession(c: C): Promise<AccountRow> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  await enforce(db, 'guest', clientIp(c), LIMITS.newGuests, now, MSG.tooManyGuests);
  const id = newId(now);
  const grant = isTestnet(c.env) ? LIMITS.grantCents : 0;
  const country = geoMode(c) === 'off' ? null : countryOf(c);
  const session = newSessionFor(c, { sql: '?', binds: [id] }, now);
  await db.batch([
    db.prepare(
      `INSERT INTO accounts (id, kind, display_name, balance_cents, country, created_at) VALUES (?, 'guest', ?, ?, ?, ?)`,
    ).bind(id, guestName(), grant, country, now),
    ...(grant > 0 ? [ledgerInsert(db, id, 'grant', grant, null, now)] : []),
    insertSeed(db, id, now),
    session.statement,
  ]);
  if (Math.random() < 0.02) await db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).bind(now).run();
  const account = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(id).first<AccountRow>();
  if (!account) throw new Error('guest account missing after insert');
  session.commit(account);
  return account;
}
