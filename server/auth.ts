// Wallet sign-in (Sign-In with Ethereum, EIP-4361), Google sign-in (Firebase ID token) and logout.
// The session moves to the wallet's / Google account's own account (created on first sign-in
// with the starting grant); the guest's balance is not merged.
import { getAddress, isAddress, verifyMessage } from 'viem';
import { createSiweMessage, generateSiweNonce, parseSiweMessage, validateSiweMessage } from 'viem/siwe';
import type { MeResponse, NonceResponse } from '../shared/api-types';
import { hashServerSeed, randomSeedHex } from '../shared/fair';
import { meResponse } from './accounts';
import { isTestnet, LIMITS } from './config';
import type { AccountRow } from './db';
import { ledgerInsert } from './db';
import type { C } from './env';
import { fail } from './errors';
import { countryOf, geoMode } from './geo';
import { enforce } from './ratelimit';
import { clearSessionCookie, clientIp, findSession, newSessionFor } from './session';
import { firebaseProjectId, GoogleTokenError, verifyFirebaseIdToken } from './google';
import { isSignInChain, signInRpcUrl } from './signin-check';
import { newId, playerName, walletName } from './util';

// EIP-4361 only allows ASCII in the statement; wallets that parse it then show a
// proper sign-in screen. The app explains the same thing in Chinese before signing.
export const SIWE_STATEMENT = 'Sign in to Voxa Bet. This only proves you own this wallet. It costs nothing and sends no transaction.';
const DEFAULT_CHAIN_ID = 97;

const MSG_SIGNATURE = '簽名沒有通過確認，請重新連接錢包再試一次。';
const MSG_NONCE = '這次登入已經過期或用過了，請重新連接錢包。';
const MSG_CHECK_DOWN = '暫時無法確認這個錢包，請稍後再試一次。';

/** The network a sign-in message names when the wallet's own isn't one we can check signatures on: Voxa Bet's. */
function fallbackChainId(c: C): number {
  const own = Number(c.env.CHAIN_ID ?? DEFAULT_CHAIN_ID);
  return isSignInChain(own) ? own : DEFAULT_CHAIN_ID;
}

export async function siweNonce(c: C, body: Record<string, unknown>): Promise<NonceResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const raw = body.address;
  if (typeof raw !== 'string' || !isAddress(raw, { strict: false })) fail(400, 'BAD_INPUT', '錢包地址不正確。');
  const asked = body.chainId === undefined || body.chainId === null ? fallbackChainId(c) : body.chainId;
  if (typeof asked !== 'number' || !Number.isSafeInteger(asked) || asked <= 0) fail(400, 'BAD_INPUT', '錢包網路不正確。');
  // Smart wallets sign for the network they're on, so the message names it when we can check it there (SIGN_IN_CHAINS).
  const chainId = isSignInChain(asked) ? asked : fallbackChainId(c);
  await enforce(db, 'siwe', clientIp(c), { limit: 30, windowMs: 60_000 }, now, '操作太頻繁，請稍後再試。');

  const url = new URL(c.req.url);
  const nonce = generateSiweNonce();
  await db.prepare(`INSERT INTO siwe_nonces (nonce, created_at) VALUES (?, ?)`).bind(nonce, now).run();
  if (Math.random() < 0.05) await db.prepare(`DELETE FROM siwe_nonces WHERE created_at < ?`).bind(now - 86_400_000).run();
  const message = createSiweMessage({
    address: getAddress(raw),
    chainId,
    domain: url.host,
    uri: url.origin,
    nonce,
    version: '1',
    statement: SIWE_STATEMENT,
    issuedAt: new Date(now),
    expirationTime: new Date(now + LIMITS.siweNonceMs),
  });
  return { ok: true, message };
}

export async function siweVerify(c: C, body: Record<string, unknown>): Promise<MeResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const { message, signature } = body;
  if (typeof message !== 'string' || message.length > 2000 || typeof signature !== 'string' || !/^0x[0-9a-fA-F]{2,1000}$/.test(signature)) {
    fail(400, 'BAD_INPUT', '登入資料不完整，請重新連接錢包。');
  }
  const url = new URL(c.req.url);
  const parsed = parseSiweMessage(message);
  const fieldsOk =
    !!parsed.address && !!parsed.nonce && !!parsed.expirationTime && parsed.uri === url.origin &&
    isSignInChain(parsed.chainId);
  if (!fieldsOk || !validateSiweMessage({ message: parsed, domain: url.host, time: new Date(now) })) {
    fail(401, 'SIGNATURE', MSG_SIGNATURE);
  }
  const address = getAddress(parsed.address!);
  const sig = signature as `0x${string}`;
  // Ordinary wallets: checked right here. Otherwise it may be a smart wallet (ERC-1271 / ERC-6492): ask the chain.
  const valid =
    (await verifyMessage({ address, message, signature: sig }).catch(() => false)) ||
    (await smartWalletSigned(c, { chainId: parsed.chainId!, address, message, signature: sig, nonce: parsed.nonce! }, now));
  if (!valid) fail(401, 'SIGNATURE', MSG_SIGNATURE);

  // Single use, 10 minutes.
  const used = await db
    .prepare(`UPDATE siwe_nonces SET used_at = ? WHERE nonce = ? AND used_at IS NULL AND created_at > ? RETURNING nonce`)
    .bind(now, parsed.nonce!, now - LIMITS.siweNonceMs)
    .first<{ nonce: string }>();
  if (!used) fail(401, 'SIGNATURE', MSG_NONCE);

  const newAccountId = newId(now);
  const grant = isTestnet(c.env) ? LIMITS.grantCents : 0;
  const country = geoMode(c) === 'off' ? null : countryOf(c);
  const serverSeed = randomSeedHex(32);
  const previous = await findSession(c);
  const session = newSessionFor(c, { sql: 'SELECT id FROM accounts WHERE address = ?', binds: [address] }, now);
  await db.batch([
    db
      .prepare(
        `INSERT INTO accounts (id, kind, address, display_name, balance_cents, country, created_at)
         VALUES (?, 'wallet', ?, ?, ?, ?, ?) ON CONFLICT(address) DO NOTHING`,
      )
      .bind(newAccountId, address, walletName(address), grant, country, now),
    // Only matches when the account was just created.
    ...(grant > 0 ? [ledgerInsert(db, newAccountId, 'grant', grant, null, now)] : []),
    db
      .prepare(
        `INSERT INTO seeds (id, account_id, server_seed, server_seed_hash, client_seed, nonce, status, created_at)
         SELECT ?, id, ?, ?, ?, 0, 'active', ? FROM accounts
         WHERE id = ? AND NOT EXISTS (SELECT 1 FROM seeds WHERE account_id = ? AND status = 'active')`,
      )
      .bind(newId(now), serverSeed, hashServerSeed(serverSeed), randomSeedHex(8), now, newAccountId, newAccountId),
    ...(previous ? [db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(previous.tokenHash)] : []),
    session.statement,
  ]);
  const account = await db.prepare(`SELECT * FROM accounts WHERE address = ?`).bind(address).first<AccountRow>();
  if (!account) throw new Error('wallet account missing after sign-in');
  session.commit(account);
  return meResponse(c, account.id);
}

/** A smart wallet's signature, checked by its contract on the message's network. Only for a nonce that can still
 *  sign in (and rate limited), so a bad signature can't make us call the chain over and over. */
async function smartWalletSigned(
  c: C,
  a: { chainId: number; address: `0x${string}`; message: string; signature: `0x${string}`; nonce: string },
  now: number,
): Promise<boolean> {
  const db = c.env.DB;
  const open = await db
    .prepare(`SELECT nonce FROM siwe_nonces WHERE nonce = ? AND used_at IS NULL AND created_at > ?`)
    .bind(a.nonce, now - LIMITS.siweNonceMs)
    .first<{ nonce: string }>();
  if (!open) fail(401, 'SIGNATURE', MSG_NONCE);
  await enforce(db, 'siwe-contract', clientIp(c), { limit: 20, windowMs: 60_000 }, now, '操作太頻繁，請稍後再試。');
  let ok: boolean;
  try {
    ok = await c.var.deps.contractSignature({
      chainId: a.chainId,
      rpcUrl: signInRpcUrl(c.env, a.chainId),
      address: a.address,
      message: a.message,
      signature: a.signature,
    });
  } catch (e) {
    console.error('[auth] smart wallet check', a.chainId, e instanceof Error ? e.message : e);
    fail(503, 'SIGNATURE', MSG_CHECK_DOWN);
  }
  return ok === true;
}

const MSG_GOOGLE = 'Google 登入沒有通過確認，請再試一次。';

export async function googleSignIn(c: C, body: Record<string, unknown>): Promise<MeResponse> {
  const db = c.env.DB;
  const deps = c.var.deps;
  const now = deps.now();
  await enforce(db, 'google', clientIp(c), { limit: 30, windowMs: 60_000 }, now, '操作太頻繁，請稍後再試。');
  let who;
  try {
    who = await verifyFirebaseIdToken(body.idToken, firebaseProjectId(c.env), now, deps.googleKeys);
  } catch (e) {
    if (e instanceof GoogleTokenError) fail(401, 'SIGNATURE', MSG_GOOGLE);
    throw e;
  }
  const newAccountId = newId(now);
  const grant = isTestnet(c.env) ? LIMITS.grantCents : 0;
  const country = geoMode(c) === 'off' ? null : countryOf(c);
  const serverSeed = randomSeedHex(32);
  const previous = await findSession(c);
  const session = newSessionFor(c, { sql: 'SELECT id FROM accounts WHERE google_sub = ?', binds: [who.sub] }, now);
  await db.batch([
    db
      .prepare(
        `INSERT INTO accounts (id, kind, google_sub, email, display_name, balance_cents, country, created_at)
         VALUES (?, 'google', ?, ?, ?, ?, ?, ?) ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email`,
      )
      .bind(newAccountId, who.sub, who.email, playerName(), grant, country, now),
    // Only matches when the account was just created.
    ...(grant > 0 ? [ledgerInsert(db, newAccountId, 'grant', grant, null, now)] : []),
    db
      .prepare(
        `INSERT INTO seeds (id, account_id, server_seed, server_seed_hash, client_seed, nonce, status, created_at)
         SELECT ?, id, ?, ?, ?, 0, 'active', ? FROM accounts
         WHERE id = ? AND NOT EXISTS (SELECT 1 FROM seeds WHERE account_id = ? AND status = 'active')`,
      )
      .bind(newId(now), serverSeed, hashServerSeed(serverSeed), randomSeedHex(8), now, newAccountId, newAccountId),
    ...(previous ? [db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(previous.tokenHash)] : []),
    session.statement,
  ]);
  const account = await db.prepare(`SELECT * FROM accounts WHERE google_sub = ?`).bind(who.sub).first<AccountRow>();
  if (!account) throw new Error('google account missing after sign-in');
  session.commit(account);
  return meResponse(c, account.id);
}

export async function logout(c: C): Promise<void> {
  const session = await findSession(c);
  if (session) await c.env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(session.tokenHash).run();
  clearSessionCookie(c);
}
