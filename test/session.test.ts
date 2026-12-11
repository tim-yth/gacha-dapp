import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../server/util';
import { createHarness, expectLedgerConsistent, row, T0 } from './helpers';
import type { Harness } from './helpers';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

describe('guest session', () => {
  it('GET /me without a cookie is 401 NO_SESSION', async () => {
    const r = await h.client().get('/api/me');
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ ok: false, error: { code: 'NO_SESSION', message: expect.any(String) } });
  });

  it('POST /session creates a guest with the starting grant and a hardened cookie', async () => {
    const p = h.client();
    const r = await p.post('/api/session');
    expect(r.status).toBe(200);
    const cookie = r.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^sb_session=[0-9a-f]{64};/);
    for (const part of ['HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=15552000']) expect(cookie).toContain(part);
    expect(cookie).not.toContain('Secure'); // http://localhost
    const a = r.body.account;
    expect(a).toMatchObject({ kind: 'guest', address: null, balance: 100, faucetNextAt: null, createdAt: T0 });
    expect(a.displayName).toMatch(/^訪客 \d{4}$/);
    expect(a.stats).toEqual({ wagered: 0, returned: 0, net: 0, plays: 0, wins: 0, pending: 0, pendingCount: 0 });
    expect(r.body.config).toEqual({
      mode: 'testnet',
      network: { chainId: 97, name: 'BNB Smart Chain 測試網' },
      currency: 'USDT',
      minBet: 0.1,
      maxBet: 1000,
      maxPayout: 1000000,
      buybackHours: 72,
      faucet: { amount: 100, cooldownMinutes: 60 },
      paused: false,
      money: null,
    });
    // Only sha256(token) is stored.
    const token = /sb_session=([0-9a-f]{64})/.exec(cookie)![1];
    expect(await row(h.db, 'SELECT account_id FROM sessions WHERE token_hash = ?', sha256Hex(token))).toEqual({ account_id: a.id });
    expect(await row(h.db, 'SELECT 1 AS x FROM sessions WHERE token_hash = ?', token)).toBeNull();
    // The cookie identifies the account; POST /session again keeps it.
    expect((await p.get('/api/me')).body.account.id).toBe(a.id);
    expect((await p.post('/api/session')).body.account.id).toBe(a.id);
    // One active seed pair, grant in the ledger.
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM seeds WHERE account_id = ? AND status = 'active'`, a.id)).toEqual({ n: 1 });
    await expectLedgerConsistent(h.db, a.id);
  });

  it('marks the cookie Secure on https', async () => {
    const r = await h.client().req('POST', 'https://gacha-dapp.pages.dev/api/session');
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toContain('Secure');
  });

  it('ignores forged or malformed cookies', async () => {
    const p = h.client();
    p.cookie = `sb_session=${'a'.repeat(64)}`;
    expect((await p.get('/api/me')).status).toBe(401);
    p.cookie = 'sb_session=not-a-token';
    expect((await p.get('/api/me')).status).toBe(401);
  });

  it('logout deletes the session and clears the cookie', async () => {
    const p = h.client();
    await p.boot();
    const r = await p.post('/api/auth/logout');
    expect(r.body).toEqual({ ok: true });
    expect(r.headers.get('set-cookie')).toMatch(/sb_session=;.*Max-Age=0/);
    expect(p.cookie).toBe('');
    expect((await p.get('/api/me')).status).toBe(401);
  });

  it('refuses writes sent from another site (they could replace or clear the session cookie)', async () => {
    const p = h.client();
    const acct = await p.boot();
    for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.example' }, { origin: 'null' }]) {
      for (const path of ['/api/session', '/api/auth/logout', '/api/wallet/faucet']) {
        const r = await p.post(path, {}, headers);
        expect(r.status, `${path} ${JSON.stringify(headers)}`).toBe(403);
        expect(r.body.error.code).toBe('FORBIDDEN');
        expect(r.headers.get('set-cookie')).toBeNull();
      }
    }
    expect((await p.get('/api/me', { 'sec-fetch-site': 'cross-site' })).status).toBe(200); // reads are fine
    expect((await p.post('/api/session', {}, { 'sec-fetch-site': 'same-origin' })).body.account.id).toBe(acct.id);
    expect((await p.post('/api/session', {}, { origin: 'http://localhost' })).body.account.id).toBe(acct.id);
  });

  it('limits new guests per IP (30 per hour)', async () => {
    for (let i = 0; i < 30; i++) expect((await h.client('203.0.113.7').post('/api/session')).status).toBe(200);
    const r = await h.client('203.0.113.7').post('/api/session');
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
    expect((await h.client('203.0.113.8').post('/api/session')).status).toBe(200);
  });

  it('renews a session past half its lifetime and expires it after 180 days', async () => {
    const p = h.client();
    const a = await p.boot();
    const start = h.clock.now;
    try {
      h.clock.now = start + 100 * 86_400_000;
      const renewed = await p.get('/api/me');
      expect(renewed.status).toBe(200);
      expect(renewed.headers.get('set-cookie')).toContain('Max-Age=15552000');
      const s = await row<{ expires_at: number }>(h.db, 'SELECT expires_at FROM sessions WHERE account_id = ?', a.id);
      expect(s!.expires_at).toBe(h.clock.now + 180 * 86_400_000);
      h.clock.now += 181 * 86_400_000;
      expect((await p.get('/api/me')).status).toBe(401);
    } finally {
      h.clock.now = start;
    }
  });
});
