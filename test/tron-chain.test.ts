// The TRON chain client against a stubbed TronGrid: what it signs (fresh ms timestamps, a recent
// reference block, nothing while the node is stuck), when a signed transaction counts as never
// minable (only well past its expiration), broadcasting (a duplicate is fine, errors are readable),
// and the API key header on every call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generatePrivateKey } from 'viem/accounts';
import { moneySettings, networkSettings } from '../server/money/config';
import { expirationOf } from '../server/money/tron-tx';
import { tronChain } from '../server/money/tron-chain';

const NILE = 3448148188;
const T0 = 1_797_000_000_000; // ms, a whole second
const env = {
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B',
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: '0x1111111111111111111111111111111111111111', decimals: 18 }]),
  MONEY_CHAINS: JSON.stringify([{ chainId: NILE, tokens: [{ symbol: 'USDT', address: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf', decimals: 6 }] }]),
  TRONGRID_API_KEY: 'test-key',
} as never;
const s = networkSettings(moneySettings(env)!, NILE)!;
const TOKEN = s.tokens[0].address;
const TO = '0x5555555555555555555555555555555555555555' as const;

/** Stub TronGrid: blocks every 3 s up to `headMs`; broadcasts answer `broadcastReply`. */
let headMs = T0;
let broadcastReply: Record<string, unknown> = { result: true };
const calls: { url: string; headers: Record<string, string>; body: any }[] = [];

beforeEach(() => {
  headMs = T0;
  broadcastReply = { result: true };
  calls.length = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, headers: init.headers as Record<string, string>, body });
    if (url.endsWith('/wallet/broadcasthex')) return new Response(JSON.stringify(broadcastReply));
    const headNumber = 1_000_000 + Math.floor((headMs - T0) / 3000);
    const n = body.params[0] === 'latest' ? headNumber : Number(body.params[0]);
    const ts = headMs - (headNumber - n) * 3000;
    const hash = `0x${n.toString(16).padStart(16, '0')}${'ab'.repeat(24)}`;
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { number: `0x${n.toString(16)}`, hash, timestamp: `0x${Math.floor(ts / 1000).toString(16)}` } }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TRON chain client', () => {
  it('signs with the wall clock in ms, so two identical payouts never share a transaction id', async () => {
    const chain = tronChain(s, generatePrivateKey());
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(T0 + 1);
    const a = await chain.signTransfer(TOKEN, TO, 1_000_000n, 0);
    now.mockReturnValue(T0 + 2);
    const b = await chain.signTransfer(TOKEN, TO, 1_000_000n, 0);
    expect(a.hash).not.toBe(b.hash);
    // Valid for about 6 minutes from the reference block, 20 blocks (60 s) behind the head.
    expect(expirationOf(a.raw)).toBe(T0 - 60_000 + 6 * 60_000);
  });

  it("won't sign while the node's newest block is more than a minute old", async () => {
    const chain = tronChain(s, generatePrivateKey());
    vi.spyOn(Date, 'now').mockReturnValue(T0 + 61_000);
    await expect(chain.signTransfer(TOKEN, TO, 1n, 0)).rejects.toThrow(/behind/);
  });

  it('counts a signed transaction as never minable only 10 minutes past its expiration (by the chain clock)', async () => {
    const chain = tronChain(s, generatePrivateKey());
    vi.spyOn(Date, 'now').mockReturnValue(T0);
    const { raw } = await chain.signTransfer(TOKEN, TO, 1n, 0);
    const exp = expirationOf(raw);
    headMs = exp + 9 * 60_000;
    expect(await chain.superseded('0x0000000000000000000000000000000000000001', 0, raw)).toBe(false);
    headMs = exp + 10 * 60_000 + 3_000;
    expect(await chain.superseded('0x0000000000000000000000000000000000000001', 0, raw)).toBe(true);
  });

  it('broadcasts the signed hex; a duplicate is fine, other answers are errors with the message decoded', async () => {
    const chain = tronChain(s, generatePrivateKey());
    vi.spyOn(Date, 'now').mockReturnValue(T0);
    const { raw } = await chain.signTransfer(TOKEN, TO, 1n, 0);
    await chain.broadcast(raw);
    const sent = calls.find((c) => c.url.endsWith('/wallet/broadcasthex'))!;
    expect(sent.url).toBe('https://nile.trongrid.io/wallet/broadcasthex');
    expect(sent.body).toEqual({ transaction: raw.slice(2) });
    broadcastReply = { result: false, code: 'DUP_TRANSACTION_ERROR' };
    await expect(chain.broadcast(raw)).resolves.toBeUndefined();
    broadcastReply = { result: false, code: 'TRANSACTION_EXPIRATION_ERROR', message: Buffer.from('transaction expired').toString('hex') };
    await expect(chain.broadcast(raw)).rejects.toThrow('TRANSACTION_EXPIRATION_ERROR transaction expired');
  });

  it('sends the TronGrid API key on every call', async () => {
    const chain = tronChain(s, generatePrivateKey());
    vi.spyOn(Date, 'now').mockReturnValue(T0);
    await chain.broadcast((await chain.signTransfer(TOKEN, TO, 1n, 0)).raw);
    expect(calls.length).toBeGreaterThan(2);
    for (const c of calls) expect(c.headers['TRON-PRO-API-KEY']).toBe('test-key');
  });
});
