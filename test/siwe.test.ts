import { getAddress, isErc6492Signature, parseErc6492Signature, recoverMessageAddress, serializeErc6492Signature } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createSiweMessage, parseSiweMessage } from 'viem/siwe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SIWE_STATEMENT } from '../server/auth';
import type { ContractSignatureArgs, ContractSignatureCheck } from '../server/signin-check';
import { createHarness, expectLedgerConsistent, row } from './helpers';
import type { Harness, TestClient } from './helpers';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

const alice = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const bob = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');

async function messageFor(p: TestClient, address: string, chainId?: number): Promise<string> {
  const r = await p.post('/api/auth/nonce', chainId === undefined ? { address } : { address, chainId });
  expect(r.status).toBe(200);
  return r.body.message;
}

describe('wallet sign-in', () => {
  it('moves the session to the wallet account (created once with the grant, guest balance not merged)', async () => {
    const p = h.client();
    const guest = await p.boot();
    await p.post('/api/games/dice/start', { amount: 10, params: { mult: 0 } });
    const guestCookie = p.cookie;

    const message = await messageFor(p, alice.address.toLowerCase(), 97);
    expect(message.startsWith(`localhost wants you to sign in with your Ethereum account:\n${alice.address}\n\n${SIWE_STATEMENT}\n`)).toBe(true);
    const fields = parseSiweMessage(message);
    expect(fields).toMatchObject({ domain: 'localhost', uri: 'http://localhost', chainId: 97, version: '1' });
    expect(fields.expirationTime!.getTime() - fields.issuedAt!.getTime()).toBe(10 * 60_000);

    const v = await p.post('/api/auth/verify', { message, signature: await alice.signMessage({ message }) });
    expect(v.status).toBe(200);
    const wallet = v.body.account;
    expect(wallet).toMatchObject({ kind: 'wallet', address: alice.address, displayName: `${alice.address.slice(0, 6)}…${alice.address.slice(-4)}`, balance: 100 });
    expect(p.cookie).not.toBe(guestCookie);
    expect((await p.get('/api/me')).body.account.id).toBe(wallet.id);

    // The guest session is gone; the guest account keeps its own balance.
    const old = h.client();
    old.cookie = guestCookie;
    expect((await old.get('/api/me')).status).toBe(401);
    expect(await row(h.db, 'SELECT balance_cents FROM accounts WHERE id = ?', guest.id)).toEqual({ balance_cents: 9000 });

    // Signing in again elsewhere reaches the same account without a second grant (chainId defaults to 97).
    const q = h.client();
    await q.boot();
    const m2 = await messageFor(q, alice.address);
    expect(parseSiweMessage(m2).chainId).toBe(97);
    const v2 = await q.post('/api/auth/verify', { message: m2, signature: await alice.signMessage({ message: m2 }) });
    expect(v2.body.account).toMatchObject({ id: wallet.id, balance: 100 });
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM ledger WHERE account_id = ? AND kind = 'grant'`, wallet.id)).toEqual({ n: 1 });
    expect(await row(h.db, `SELECT COUNT(*) AS n FROM seeds WHERE account_id = ? AND status = 'active'`, wallet.id)).toEqual({ n: 1 });
    await expectLedgerConsistent(h.db, wallet.id);

    // Logout → no session; the app then boots a fresh guest.
    await q.post('/api/auth/logout');
    expect((await q.get('/api/me')).status).toBe(401);
    expect((await q.post('/api/session')).body.account.kind).toBe('guest');
  });

  it('rejects a message made for another domain (and leaves the nonce usable)', async () => {
    const p = h.client();
    await p.boot();
    const genuine = await messageFor(p, alice.address);
    const f = parseSiweMessage(genuine);
    const forged = createSiweMessage({
      address: alice.address, chainId: 97, domain: 'evil.example', uri: 'https://evil.example', nonce: f.nonce!, version: '1',
      statement: SIWE_STATEMENT, issuedAt: f.issuedAt!, expirationTime: f.expirationTime!,
    });
    const bad = await p.post('/api/auth/verify', { message: forged, signature: await alice.signMessage({ message: forged }) });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('SIGNATURE');
    const ok = await p.post('/api/auth/verify', { message: genuine, signature: await alice.signMessage({ message: genuine }) });
    expect(ok.status).toBe(200);
  });

  it('rejects a reused nonce', async () => {
    const p = h.client();
    await p.boot();
    const message = await messageFor(p, bob.address);
    const signature = await bob.signMessage({ message });
    expect((await p.post('/api/auth/verify', { message, signature })).status).toBe(200);
    const again = await h.client().post('/api/auth/verify', { message, signature });
    expect(again.status).toBe(401);
    expect(again.body.error).toEqual({ code: 'SIGNATURE', message: '這次登入已經過期或用過了，請重新連接錢包。' });
  });

  it('rejects an expired message, a wrong signer and a tampered message', async () => {
    const p = h.client();
    await p.boot();
    const t0 = h.clock.now;
    try {
      const late = await messageFor(p, alice.address);
      const lateSig = await alice.signMessage({ message: late });
      h.clock.now = t0 + 10 * 60_000;
      expect((await p.post('/api/auth/verify', { message: late, signature: lateSig })).status).toBe(401);
    } finally {
      h.clock.now = t0;
    }
    const m = await messageFor(p, alice.address);
    expect((await p.post('/api/auth/verify', { message: m, signature: await bob.signMessage({ message: m }) })).status).toBe(401);
    const tampered = m.replace('Chain ID: 97', 'Chain ID: 56');
    expect((await p.post('/api/auth/verify', { message: tampered, signature: await alice.signMessage({ message: m }) })).status).toBe(401);
    expect((await p.post('/api/auth/verify', { message: m, signature: 'not-hex' })).status).toBe(400);
    // The untouched message still signs in (failed attempts didn't burn the nonce).
    expect((await p.post('/api/auth/verify', { message: m, signature: await alice.signMessage({ message: m }) })).status).toBe(200);
  });

  it('validates nonce requests', async () => {
    const p = h.client();
    expect((await p.post('/api/auth/nonce', { address: '0x1234' })).status).toBe(400);
    expect((await p.post('/api/auth/nonce', { address: alice.address, chainId: 0 })).status).toBe(400);
    expect((await p.post('/api/auth/nonce', { address: alice.address, chainId: '97' })).status).toBe(400);
  });
});

// ---------- smart wallets (Coinbase Smart Wallet / Base Account): ERC-1271 and ERC-6492 ----------
// The chain is never called: a fake contract check stands in for the wallet's contract. It knows
// one deployed smart wallet (ERC-1271: its owner's plain signature) and one not deployed yet
// (ERC-6492: the owner's signature wrapped with the factory call that would create it).

const owner = privateKeyToAccount('0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba');
const deployed = getAddress('0x1111111111111111111111111111111111111111');
const counterfactual = getAddress('0x2222222222222222222222222222222222222222');
const factory = getAddress('0x0ba5ed0c6aa8c49038f819e587e2633c4a9f428a');

describe('smart wallet sign-in', () => {
  const calls: ContractSignatureArgs[] = [];
  let chainDown = false;
  const contractSignature: ContractSignatureCheck = async (a) => {
    calls.push(a);
    if (chainDown) throw new Error('fetch failed');
    let sig = a.signature;
    if (isErc6492Signature(sig)) {
      const p = parseErc6492Signature(sig);
      if (a.address !== counterfactual || p.address !== factory || p.data !== '0xdeadbeef') return false;
      sig = p.signature;
    } else if (a.address !== deployed) return false;
    return (await recoverMessageAddress({ message: a.message, signature: sig })) === owner.address;
  };
  let s: Harness;
  beforeAll(async () => {
    s = await createHarness({ env: { SIGNIN_RPC_URLS: JSON.stringify({ 8453: 'https://base.example/rpc' }) }, deps: { contractSignature } });
  });
  afterAll(async () => {
    await s.dispose();
  });

  it('signs in a deployed smart wallet (ERC-1271) on Base, checked through the Base node', async () => {
    const p = s.client();
    await p.boot();
    calls.length = 0;
    const message = await messageFor(p, deployed, 8453);
    expect(parseSiweMessage(message).chainId).toBe(8453);
    const v = await p.post('/api/auth/verify', { message, signature: await owner.signMessage({ message }) });
    expect(v.status).toBe(200);
    expect(v.body.account).toMatchObject({ kind: 'wallet', address: deployed });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ chainId: 8453, rpcUrl: 'https://base.example/rpc', address: deployed });
  });

  it('signs in a smart wallet that is not deployed yet (ERC-6492) on Ethereum, with the public node', async () => {
    const p = s.client();
    await p.boot();
    calls.length = 0;
    const message = await messageFor(p, counterfactual, 1);
    const signature = serializeErc6492Signature({ address: factory, data: '0xdeadbeef', signature: await owner.signMessage({ message }) });
    const v = await p.post('/api/auth/verify', { message, signature });
    expect(v.status).toBe(200);
    expect(v.body.account.address).toBe(counterfactual);
    expect(calls[0]).toMatchObject({ chainId: 1, rpcUrl: 'https://ethereum-rpc.publicnode.com' });
    // Single use, like any other sign-in; a used nonce never reaches the chain again.
    calls.length = 0;
    const again = await s.client().post('/api/auth/verify', { message, signature });
    expect(again.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('rejects a smart wallet signature its contract refuses, and an ordinary wallet never asks the chain', async () => {
    const p = s.client();
    await p.boot();
    const m = await messageFor(p, deployed, 8453);
    expect((await p.post('/api/auth/verify', { message: m, signature: await bob.signMessage({ message: m }) })).status).toBe(401);
    const wrapped = serializeErc6492Signature({ address: factory, data: '0xbad0', signature: await owner.signMessage({ message: m }) });
    expect((await p.post('/api/auth/verify', { message: m, signature: wrapped })).status).toBe(401);
    calls.length = 0;
    const e = await messageFor(p, alice.address, 56);
    expect((await p.post('/api/auth/verify', { message: e, signature: await alice.signMessage({ message: e }) })).status).toBe(200);
    expect(calls).toHaveLength(0);
  });

  it('answers clearly (503, nonce kept) when the chain can\'t be reached', async () => {
    const p = s.client();
    await p.boot();
    const message = await messageFor(p, deployed, 8453);
    const signature = await owner.signMessage({ message });
    chainDown = true;
    try {
      const down = await p.post('/api/auth/verify', { message, signature });
      expect(down.status).toBe(503);
      expect(down.body.error).toEqual({ code: 'SIGNATURE', message: '暫時無法確認這個錢包，請稍後再試一次。' });
    } finally {
      chainDown = false;
    }
    expect((await p.post('/api/auth/verify', { message, signature })).status).toBe(200);
  });

  it('only names networks it can check: others fall back to Voxa Bet\'s, and messages naming them are refused', async () => {
    const p = s.client();
    await p.boot();
    expect(parseSiweMessage(await messageFor(p, deployed, 137)).chainId).toBe(97);
    const real = parseSiweMessage(await messageFor(p, deployed, 8453));
    const forged = createSiweMessage({
      address: deployed, chainId: 137, domain: 'localhost', uri: 'http://localhost', nonce: real.nonce!, version: '1',
      statement: SIWE_STATEMENT, issuedAt: real.issuedAt!, expirationTime: real.expirationTime!,
    });
    calls.length = 0;
    expect((await p.post('/api/auth/verify', { message: forged, signature: await owner.signMessage({ message: forged }) })).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
});
