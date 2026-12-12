// Google sign-in (server/google.ts, POST /api/auth/google) and the operator's Google access to
// /api/admin/* — with Firebase-style ID tokens signed by a key made here.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GoogleJwk } from '../server/google';
import { createHarness, row } from './helpers';
import type { Harness } from './helpers';

const PROJECT = 'cccbettt';
const ADMIN = 'boss@example.com';

let h: Harness;
let signer: CryptoKeyPair;
let other: CryptoKeyPair;
let jwk: GoogleJwk;

const b64url = (bytes: Uint8Array | string) =>
  Buffer.from(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes).toString('base64url');

async function token(claims: Record<string, unknown> = {}, opts: { kid?: string; key?: CryptoKey; alg?: string } = {}): Promise<string> {
  const now = Math.floor(h.clock.now / 1000);
  const payload = {
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    auth_time: now - 10,
    iat: now - 10,
    exp: now + 3600,
    sub: 'google-uid-1',
    email: 'Player@Example.com',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
    ...claims,
  };
  const head = b64url(JSON.stringify({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? 'k1', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', opts.key ?? signer.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}

beforeAll(async () => {
  const params = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' } as const;
  signer = (await crypto.subtle.generateKey(params, true, ['sign', 'verify'])) as CryptoKeyPair;
  other = (await crypto.subtle.generateKey(params, true, ['sign', 'verify'])) as CryptoKeyPair;
  jwk = { ...((await crypto.subtle.exportKey('jwk', signer.publicKey)) as JsonWebKey), kid: 'k1' };
  h = await createHarness({ env: { FIREBASE_PROJECT_ID: PROJECT, ADMIN_EMAILS: ` ${ADMIN}, second@example.com` }, deps: { googleKeys: async () => [jwk] } });
});
afterAll(async () => {
  await h.dispose();
});

describe('player Google sign-in', () => {
  it('creates a Google account once, with an anonymous public name, and switches the session to it', async () => {
    const p = h.client();
    const guest = await p.boot();
    const r = await p.post('/api/auth/google', { idToken: await token() });
    expect(r.status).toBe(200);
    const a = r.body.account;
    expect(a).toMatchObject({ kind: 'google', email: 'player@example.com', address: null, balance: 100 });
    expect(a.id).not.toBe(guest.id);
    expect(a.displayName).toMatch(/^玩家 \d{4}$/);
    expect((await p.get('/api/me')).body.account.id).toBe(a.id);
    // The guest's session is gone; signing in again (another device) finds the same account.
    const q = h.client();
    await q.boot();
    const again = await q.post('/api/auth/google', { idToken: await token({ email: 'player@example.com' }) });
    expect(again.body.account).toMatchObject({ id: a.id, balance: 100 });
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM ledger WHERE account_id = ? AND kind = 'grant'`, a.id)).toEqual({ n: 1 });
    // Other players never see the email.
    expect((await h.client().post('/api/session')).body.account.email).toBeNull();
  });

  it('can play after confirming 18+ like everyone else; money still needs a wallet', async () => {
    const p = h.client();
    await p.boot();
    await p.post('/api/auth/google', { idToken: await token({ sub: 'google-uid-2' }) });
    expect((await p.post('/api/games/dice/start', { amount: 1, params: { mult: 2 } })).body.error.code).toBe('AGE_REQUIRED');
    await p.adult();
    expect((await p.post('/api/games/dice/start', { amount: 1, params: { mult: 2 } })).status).toBe(200);
  });

  it('refuses tokens that are forged, for another project, expired, not from Google or malformed', async () => {
    const now = Math.floor(h.clock.now / 1000);
    const bad = [
      await token({ aud: 'someone-else' }),
      await token({ iss: 'https://securetoken.google.com/someone-else' }),
      await token({ exp: now - 600 }),
      await token({ iat: now + 3600, auth_time: now + 3600 }),
      await token({ sub: '' }),
      await token({ firebase: { sign_in_provider: 'password' } }),
      await token({}, { key: other.privateKey }),
      await token({}, { kid: 'unknown' }),
      (await token()).replace(/\.[^.]+$/, '.AAAA'),
      'not-a-token',
      '',
    ];
    for (const idToken of [...bad, 123, null]) {
      const p = h.client();
      await p.boot();
      const r = await p.post('/api/auth/google', { idToken });
      expect(r.status, String(idToken).slice(0, 40)).toBe(401);
      expect(r.body.error).toEqual({ code: 'SIGNATURE', message: 'Google 登入沒有通過確認，請再試一次。' });
    }
  });
});

describe('operator Google access', () => {
  const me = async (headers: Record<string, string>) => h.client('198.51.100.7').get('/api/admin/me', headers);

  it('lets only the listed, verified emails in', async () => {
    const ok = await me({ authorization: `Bearer ${await token({ email: 'BOSS@example.com' })}` });
    expect(ok.status).toBe(200);
    expect(ok.body.who).toEqual({ via: 'google', email: ADMIN });
    expect((await me({ authorization: `Bearer ${await token({ email: 'second@example.com', sub: 'x2' })}` })).status).toBe(200);

    const stranger = await h.client('198.51.100.8').get('/api/admin/me', { authorization: `Bearer ${await token()}` });
    expect(stranger.status).toBe(403);
    expect(stranger.body.error.message).toBe('這個 Google 帳號沒有管理權限。');
    const unverified = await h.client('198.51.100.8').get('/api/admin/me', { authorization: `Bearer ${await token({ email: ADMIN, email_verified: false })}` });
    expect(unverified.status).toBe(403);
    const forged = await h.client('198.51.100.8').get('/api/admin/overview', { authorization: `Bearer ${await token({ email: ADMIN }, { key: other.privateKey })}` });
    expect(forged.status).toBe(403);
    // Scripts still use the key.
    expect((await me({ 'x-admin-key': 'test-admin-key-0123456789' })).body.who).toEqual({ via: 'key' });
  });

  it('counts bad Google tokens toward the lockout', async () => {
    const c = h.client('198.51.100.9');
    for (let i = 0; i < 10; i++) expect((await c.get('/api/admin/me', { authorization: `Bearer ${await token()}` })).status).toBe(403);
    const locked = await c.get('/api/admin/me', { authorization: `Bearer ${await token({ email: ADMIN })}` });
    expect(locked.status).toBe(429);
  });
});
