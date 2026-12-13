// Telegram notifications and one-tap approval, against a fake chain and a fake Telegram:
// review withdrawals told once with buttons (and retried when Telegram fails), approve/reject
// from the owner's taps, wrong secrets and strangers ignored, the cross-site guard, /status and
// /pending, throttled hot-wallet alerts, failed / stuck / unmatched reports, the daily summary;
// with a second network (Polygon Amoy): its own explorer, fee coin, alerts and /status section;
// with a TRON network: "T…" addresses, Tronscan links (transaction id without 0x) and TRX in 6 decimals.
import { keccak256, toHex } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ChainClient, TransferLog, TxReceipt } from '../server/money/chain';
import { amount, dailyText, decimal, sweeperGasText, taipeiTime, units } from '../server/notify/format';
import { runNotifyJobs } from '../server/notify/jobs';
import type { Keyboard, TelegramClient } from '../server/notify/telegram';
import { telegramClient, TelegramError } from '../server/notify/telegram';
import { fromTron, toTron } from '../shared/tron';
import { createHarness, expectLedgerConsistent, row, TestClient } from './helpers';
import type { Harness } from './helpers';

const DEP = '0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B' as const;
const USDT = '0x1111111111111111111111111111111111111111' as const;
const HOT = '0x3333333333333333333333333333333333333333' as const;
const U = 10n ** 18n;
const OWNER = '6093096032';
const SECRET = 'test-webhook-secret-0123456789';
const TOKEN = '123456:TEST-token-abcdefghijklmnopqrstuvwxyz';
const MIN = 60_000;
const HOUR = 60 * MIN;

const alice = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const bob = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const carol = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');

/** Enough chain for deposits and balances (nothing is paid out in these tests). */
class FakeChain implements ChainClient {
  head = 1_000;
  receipts = new Map<string, TxReceipt>();
  balances = new Map<string, bigint>();
  native = new Map<string, bigint>();
  private seq = 0;

  key(token: string, owner: string) {
    return `${token.toLowerCase()}:${owner.toLowerCase()}`;
  }
  setBalance(token: `0x${string}`, owner: `0x${string}`, value: bigint) {
    this.balances.set(this.key(token, owner), value);
  }
  transfer(token: `0x${string}`, from: `0x${string}`, to: `0x${string}`, value: bigint): Hex {
    const txHash = keccak256(toHex(`notify-tx-${++this.seq}`));
    const blockNumber = ++this.head;
    const log: TransferLog = { token, from, to, value, txHash, logIndex: 0, blockNumber };
    this.receipts.set(txHash, { status: 'success', blockNumber, transfers: [log] });
    return txHash;
  }
  /** The network this fake is (the money code checks the node, the token decimals and the factory first). */
  id = 97;
  async chainId() {
    return this.id;
  }
  async tokenDecimals() {
    return 18;
  }
  async factoryAddressOf(): Promise<`0x${string}`> {
    throw new Error('no deposit factory in these tests');
  }
  async blockNumber() {
    return this.head;
  }
  async receipt(h: Hex) {
    return this.receipts.get(h) ?? null;
  }
  async transfersTo() {
    return [];
  }
  async transfersToAny() {
    return [];
  }
  async tokenBalance(token: `0x${string}`, owner: `0x${string}`) {
    return this.balances.get(this.key(token, owner)) ?? 0n;
  }
  async nativeBalance(owner: `0x${string}`) {
    return this.native.get(owner.toLowerCase()) ?? 10n ** 17n;
  }
  hotAddress() {
    return HOT;
  }
  async nonce() {
    return 0;
  }
  async superseded() {
    return false;
  }
  async signTransfer(): Promise<{ raw: Hex; hash: Hex }> {
    throw new Error('not used');
  }
  async broadcast() {
    throw new Error('not used');
  }
}

interface Sent {
  chatId: string;
  text: string;
  keyboard?: Keyboard;
  id: number;
}

/** Records every call; checks the HTML is something Telegram accepts. */
class FakeTelegram implements TelegramClient {
  sent: Sent[] = [];
  edits: { chatId: string; messageId: number; text: string; keyboard?: Keyboard }[] = [];
  answers: { id: string; text?: string }[] = [];
  badHtml: string[] = [];
  /** Fail the next n sendMessage calls with `failError` (default: a Telegram outage). */
  failSends = 0;
  failError = new TelegramError('sendMessage', 502, 'Bad Gateway');
  attempts = 0;
  private seq = 500;

  check(text: string) {
    const rest = text.replace(/<b>|<\/b>|<a href="[^"<>]*">|<\/a>/g, '');
    const n = (re: RegExp) => (text.match(re) ?? []).length;
    if (/[<>]/.test(rest) || n(/<b>/g) !== n(/<\/b>/g) || n(/<a /g) !== n(/<\/a>/g) || text.length > 4_096) this.badHtml.push(text);
  }
  async sendMessage(chatId: string, text: string, keyboard?: Keyboard) {
    this.attempts++;
    if (this.failSends > 0) {
      this.failSends--;
      throw this.failError;
    }
    this.check(text);
    const id = ++this.seq;
    this.sent.push({ chatId, text, keyboard, id });
    return id;
  }
  async editMessageText(chatId: string, messageId: number, text: string, keyboard?: Keyboard) {
    this.check(text);
    this.edits.push({ chatId, messageId, text, keyboard });
  }
  async answerCallbackQuery(id: string, text?: string) {
    this.answers.push({ id, text });
  }
  /** Messages sent since `mark` whose text includes `part`. */
  since(mark: number, part = '') {
    return this.sent.slice(mark).filter((s) => s.text.includes(part));
  }
}

let h: Harness;
let chain: FakeChain;
let tg: FakeTelegram;
const ENV = {
  MONEY: 'on',
  CHAIN_ID: '97',
  DEPOSIT_ADDRESS: DEP,
  MONEY_TOKENS: JSON.stringify([{ symbol: 'USDT', address: USDT, decimals: 18 }]),
  MONEY_CONFIRMATIONS: '3',
  MONEY_MIN_WITHDRAW: '1',
  MONEY_AUTO_WITHDRAW_MAX: '50',
  MONEY_DAILY_WITHDRAW_MAX: '80',
  HOT_WALLET_ADDRESS: HOT,
  DEPOSIT_ROLLOVER: '0',
  NOTIFY: 'on',
  TELEGRAM_OWNER_ID: OWNER,
  TELEGRAM_BOT_TOKEN: TOKEN,
  TELEGRAM_WEBHOOK_SECRET: SECRET,
};

beforeAll(async () => {
  chain = new FakeChain();
  tg = new FakeTelegram();
  h = await createHarness({ env: ENV, deps: { chain: () => chain, telegram: () => tg } });
  chain.setBalance(USDT, HOT, 1_000n * U);
});
afterAll(async () => {
  await h.dispose();
});
afterEach(() => {
  expect(tg.badHtml).toEqual([]);
});

/** One notification run of the cron worker. */
function notify(env: Partial<typeof ENV> & Record<string, string> = {}) {
  return runNotifyJobs({ ...h.env, ...env, HOT_WALLET_KEY: 'unused-by-fake' }, { now: () => h.clock.now, chain: () => chain, telegram: () => tg });
}

let updateId = 1;

function tap(data: string, messageId: number, from = Number(OWNER), chat = Number(OWNER)) {
  const id = ++updateId;
  return {
    update_id: id,
    callback_query: {
      id: `cb-${id}`,
      from: { id: from, is_bot: false, first_name: 'Tim' },
      message: { message_id: messageId, chat: { id: chat, type: chat === Number(OWNER) ? 'private' : 'group' }, date: 0, text: '提領等你核准' },
      chat_instance: '1',
      data,
    },
  };
}

function command(text: string, from = Number(OWNER), chat = Number(OWNER)) {
  const id = ++updateId;
  return { update_id: id, message: { message_id: id, from: { id: from, is_bot: false }, chat: { id: chat, type: 'private' }, date: 0, text } };
}

function hook(update: unknown, headers: Record<string, string> = { 'x-telegram-bot-api-secret-token': SECRET }) {
  return h.client().post('/api/telegram/webhook', update, headers);
}

async function walletClient(acct: typeof alice): Promise<{ p: TestClient; id: string }> {
  const p = h.client();
  await p.boot();
  const n = await p.post('/api/auth/nonce', { address: acct.address, chainId: 97 });
  const v = await p.post('/api/auth/verify', { message: n.body.message, signature: await acct.signMessage({ message: n.body.message }) });
  expect(v.status).toBe(200);
  return { p, id: v.body.account.id };
}

/** A wallet player with a credited deposit and a withdrawal of `amount` (over 50: waits for review). */
async function withdrawal(acct: typeof alice, deposit: bigint, amt: number): Promise<{ p: TestClient; accountId: string; id: string }> {
  h.clock.now += 61_000; // a fresh per-minute request window
  const w = await walletClient(acct);
  const tx = chain.transfer(USDT, acct.address, DEP, deposit);
  chain.head += 3;
  expect((await w.p.post('/api/wallet/deposits', { txHash: tx })).body.status).toBe('done');
  const r = await w.p.post('/api/wallet/withdrawals', { token: 'USDT', amount: amt });
  expect(r.status).toBe(200);
  return { p: w.p, accountId: w.id, id: r.body.withdrawal.id };
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

describe('format', () => {
  it('writes amounts, token units and Taiwan time the way the owner reads them', () => {
    expect(amount(12_000)).toBe('120.00 USDT');
    expect(amount(123_456_789, 'USDC')).toBe('1,234,567.89 USDC');
    expect(amount(-8_000, 'USDT', true)).toBe('-80.00 USDT');
    expect(amount(5, 'USDT', true)).toBe('+0.05 USDT');
    expect(units(1_234_567n * 10n ** 15n, 18)).toBe('1,234.56'); // cut, not rounded
    expect(units(1_200_000_000_000_000n, 18, 4)).toBe('0.0012');
    expect(decimal('999.999', 2)).toBe('999.99');
    expect(taipeiTime(Date.UTC(2026, 11, 11, 13, 5))).toBe('12/11 21:05');
  });
});

describe('telegram client', () => {
  it('posts HTML with buttons to the Bot API and never puts the token in an error', async () => {
    const calls: { url: string; body: any }[] = [];
    const ok = telegramClient(TOKEN, async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return Response.json({ ok: true, result: { message_id: 42 } });
    });
    expect(await ok.sendMessage(OWNER, '<b>hi</b>', [[{ text: '✅ 核准', callback_data: 'approve:x' }]])).toBe(42);
    expect(calls[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(calls[0].body).toMatchObject({
      chat_id: OWNER, text: '<b>hi</b>', parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [[{ text: '✅ 核准', callback_data: 'approve:x' }]] },
    });
    await ok.editMessageText(OWNER, 42, 'done');
    expect(calls[1].body.reply_markup).toEqual({ inline_keyboard: [] }); // buttons removed

    const down = telegramClient(TOKEN, async (url) => {
      throw new TypeError(`fetch failed: ${url}`);
    });
    const e1 = await down.sendMessage(OWNER, 'x').catch((e) => e);
    expect(e1).toBeInstanceOf(TelegramError);
    expect(String(e1.message)).not.toContain(TOKEN.split(':')[1]);
    const refused = telegramClient(TOKEN, async () => Response.json({ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 7 } }));
    const e2 = await refused.sendMessage(OWNER, 'x').catch((e) => e);
    expect(e2).toMatchObject({ code: 429, retryAfter: 7 });
  });
});

describe('withdrawal waiting for review', () => {
  let aliceW: { p: TestClient; accountId: string; id: string };

  it('is told once, with the player totals and two buttons; a failed send is retried', async () => {
    aliceW = await withdrawal(alice, 200n * U, 60);
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, aliceW.id)).toEqual({ status: 'review', reason: '超過自動出款金額' });

    tg.failSends = 1;
    const failed = await notify();
    expect(failed).toMatchObject({ ran: true, sent: 0 });
    expect(failed.error).toContain('502');
    expect(tg.sent).toEqual([]);
    expect(await row(h.db, `SELECT notified_at FROM withdrawals WHERE id = ?`, aliceW.id)).toEqual({ notified_at: null });

    expect(await notify()).toMatchObject({ ran: true, sent: 1 });
    expect(await notify()).toMatchObject({ ran: true, sent: 0 }); // never twice
    expect(tg.sent).toHaveLength(1);
    const msg = tg.sent[0];
    expect(msg.chatId).toBe(OWNER);
    expect(msg.keyboard).toEqual([[{ text: '✅ 核准', callback_data: `approve:${aliceW.id}` }, { text: '❌ 拒絕', callback_data: `reject:${aliceW.id}` }]]);
    for (const part of [
      '<b>提領等你核准</b>（測試網）',
      '<b>60.00 USDT</b>',
      `玩家錢包 <a href="https://testnet.bscscan.com/address/${alice.address}">${short(alice.address)}</a>`,
      '原因：超過自動出款金額',
      '・儲值 200.00 USDT',
      '・已提領 0.00 USDT',
      '・遊戲輸贏 0.00 USDT（0 局）',
    ]) expect(msg.text).toContain(part);
    expect(msg.text).toMatch(/・目前餘額 [\d,]+\.\d\d USDT/);
  });

  it('is approved with one tap by the owner: queued, the message shows it and loses its buttons', async () => {
    const msg = tg.sent.find((s) => s.keyboard?.[0][0].callback_data === `approve:${aliceW.id}`)!;
    const r = await hook(tap(`approve:${aliceW.id}`, msg.id));
    expect(r.status).toBe(200);
    const w = await row(h.db, `SELECT status, approved_at FROM withdrawals WHERE id = ?`, aliceW.id);
    expect(w.status).toBe('queued');
    expect(w.approved_at).toBe(h.clock.now);
    expect(tg.answers.at(-1)).toMatchObject({ text: '已核准' });
    const edit = tg.edits.at(-1)!;
    expect(edit).toMatchObject({ chatId: OWNER, messageId: msg.id, keyboard: undefined });
    expect(edit.text).toContain('<b>60.00 USDT</b>');
    expect(edit.text).toContain('原因：超過自動出款金額'); // as it was when the owner decided
    expect(edit.text.endsWith('<b>已核准，下一分鐘出款</b>')).toBe(true);
    expect(await row(h.db, `SELECT actor, action FROM audit_logs WHERE detail_json LIKE ?`, `%${aliceW.id}%`)).toEqual({ actor: 'telegram', action: 'withdrawal_approve' });

    // A second tap (or one on an old copy) changes nothing.
    await hook(tap(`approve:${aliceW.id}`, msg.id));
    expect((await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, aliceW.id)).status).toBe('queued');
    expect(tg.answers.at(-1)).toMatchObject({ text: '這筆已經處理過了' });
    expect(tg.edits.at(-1)!.text).toContain('這筆已經處理過了（已核准，等待出款）');
  });

  it('is rejected with one tap: refunded to the player', async () => {
    const bobW = await withdrawal(bob, 100n * U, 70);
    const before = (await bobW.p.get('/api/me')).body.account.balance;
    const mark = tg.sent.length;
    await notify();
    const msg = tg.since(mark, '70.00 USDT')[0];
    expect(msg.keyboard?.[0][1].callback_data).toBe(`reject:${bobW.id}`);
    expect((await hook(tap(`reject:${bobW.id}`, msg.id))).status).toBe(200);
    expect(await row(h.db, `SELECT status, reason FROM withdrawals WHERE id = ?`, bobW.id)).toEqual({ status: 'rejected', reason: '在 Telegram 拒絕' });
    expect((await bobW.p.get('/api/me')).body.account.balance).toBe(Math.round((before + 70) * 100) / 100);
    expect(tg.edits.at(-1)!.text.endsWith('<b>已拒絕，已退回玩家餘額</b>')).toBe(true);
    await expectLedgerConsistent(h.db, bobW.accountId);
  });

  it('ignores a wrong secret and anyone but the owner in their own chat', async () => {
    const carolW = await withdrawal(carol, 100n * U, 55);
    const counts = () => [tg.sent.length, tg.edits.length, tg.answers.length];
    const before = counts();
    expect((await hook(tap(`approve:${carolW.id}`, 1), { 'x-telegram-bot-api-secret-token': 'wrong-secret-0123456789' })).status).toBe(403);
    expect((await hook(tap(`approve:${carolW.id}`, 1), {})).status).toBe(403);
    expect((await hook(tap(`approve:${carolW.id}`, 1, 777))).status).toBe(200); // someone else
    expect((await hook(tap(`approve:${carolW.id}`, 1, Number(OWNER), -100123))).status).toBe(200); // the owner, but in a group
    expect((await hook(command('/status', 777))).status).toBe(200);
    expect((await hook({ update_id: 1 })).status).toBe(200); // nothing in it
    expect(counts()).toEqual(before);
    expect((await row(h.db, `SELECT status FROM withdrawals WHERE id = ?`, carolW.id)).status).toBe('review');
  });

  it('gets through the cross-site write guard (Telegram sends no Origin or Sec-Fetch-Site); browsers from other sites do not', async () => {
    const ok = await h.client().req('POST', '/api/telegram/webhook', command('/help'), { 'x-telegram-bot-api-secret-token': SECRET });
    expect(ok.status).toBe(200);
    expect(tg.sent.at(-1)!.text).toContain('/pending');
    const browser = await h.client().req('POST', '/api/telegram/webhook', command('/help'), {
      'x-telegram-bot-api-secret-token': SECRET, 'sec-fetch-site': 'cross-site', origin: 'https://evil.example',
    });
    expect(browser.status).toBe(403);
  });
});

describe('owner commands', () => {
  it('/status gives the admin report numbers; /pending lists review withdrawals with buttons', async () => {
    let mark = tg.sent.length;
    await hook(command('/status'));
    const [status] = tg.since(mark);
    const report = (await h.client().get('/api/admin/money', { 'x-admin-key': 'test-admin-key-0123456789' })).body;
    expect(status.text).toContain('<b>現況</b>（測試網）');
    expect(status.text).toContain(`・玩家儲值合計 ${amount(Math.round(report.totals.deposited * 100))}`);
    expect(status.text).toContain(`・待出款 ${amount(Math.round(report.totals.owed * 100))}（等你核准 1、排隊 1、出款中 0）`);
    expect(status.text).toContain(`・出款錢包 <a href="https://testnet.bscscan.com/address/${HOT}">${short(HOT)}</a>：USDT 1,000.00、BNB 0.1000`);
    expect(status.text).toContain(`・儲值地址 <a href="https://testnet.bscscan.com/address/${DEP}">`);

    mark = tg.sent.length;
    await hook(command('/pending@llbbeettbot'));
    const listed = tg.since(mark);
    expect(listed).toHaveLength(1); // carol's 55.00
    expect(listed[0].text).toContain('<b>55.00 USDT</b>');
    expect(listed[0].keyboard?.[0].map((b) => b.callback_data.split(':')[0])).toEqual(['approve', 'reject']);
    expect(await notify()).toMatchObject({ sent: 0 }); // just shown: the cron doesn't repeat it
  });
});

describe('alerts', () => {
  it('hot wallet short: told at most once every 6 hours per condition', async () => {
    chain.setBalance(USDT, HOT, 10n * U);
    chain.native.set(HOT.toLowerCase(), 12n * 10n ** 14n); // 0.0012 BNB
    const need = (await row(h.db, `SELECT SUM(amount_cents) AS c FROM withdrawals WHERE status IN ('queued', 'review') AND token = 'USDT'`)).c;
    let mark = tg.sent.length;
    await notify();
    const [alert] = tg.since(mark, '出款錢包不夠付');
    expect(alert.text).toContain(`・USDT：錢包有 10.00，等出款的要 ${amount(need, '')}`.trim());
    expect(alert.text).toContain(`（差 ${amount(need - 1_000, 'USDT')}）`);
    expect(alert.text).toContain('・手續費 BNB 只剩 0.0012（低於 0.0005 會停止出款）');

    mark = tg.sent.length;
    h.clock.now += MIN;
    await notify();
    h.clock.now += 5 * HOUR;
    await notify();
    expect(tg.since(mark, '出款錢包不夠付')).toEqual([]);
    h.clock.now += HOUR;
    await notify();
    expect(tg.since(mark, '出款錢包不夠付')).toHaveLength(1);

    // Topped up: quiet again.
    chain.setBalance(USDT, HOT, 1_000n * U);
    chain.native.delete(HOT.toLowerCase());
    h.clock.now += 7 * HOUR;
    mark = tg.sent.length;
    await notify();
    expect(tg.since(mark, '出款錢包不夠付')).toEqual([]);
  });

  it('failed, stuck and unmatched: each told once; old ones are not reported', async () => {
    const now = h.clock.now;
    const since = (await row(h.db, `SELECT at FROM notify_state WHERE key = 'since'`)).at;
    const make = async (status: string, fields: Record<string, unknown>) => {
      const id = `w-${status}-${Math.random().toString(36).slice(2, 8)}`;
      const acct = (await row(h.db, `SELECT id FROM accounts WHERE kind = 'wallet' LIMIT 1`)).id;
      const f = { reason: null, tx_hash: null, sent_at: null, done_at: null, nonce: null, ...fields };
      await h.db
        .prepare(
          `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, reason, nonce,
             tx_hash, created_at, updated_at, sent_at, done_at) VALUES (?, ?, 97, 'USDT', ?, ?, 3300, '33000000000000000000', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, acct, USDT, alice.address, status, f.reason, f.nonce, f.tx_hash, now - HOUR, now, f.sent_at, f.done_at)
        .run();
      return id;
    };
    const hash = `0x${'ab'.repeat(32)}`;
    await make('failed', { reason: '鏈上交易沒有成功', tx_hash: hash, done_at: now - MIN });
    await make('failed', { reason: '鏈上交易沒有成功', done_at: since - MIN }); // before notifications started
    await make('sent', { reason: '交易很久沒有上鏈，請人工確認', tx_hash: hash, sent_at: now - 20 * MIN, nonce: 1 });
    await make('signed', { reason: '送出時出錯，會自動重試：node down', tx_hash: hash, nonce: 2 }); // never sent: noticed from when it is first seen
    const deposit = (id: string, cents: number) =>
      h.db
        .prepare(
          `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, tx_hash, log_index, block_number, amount_raw,
             amount_cents, status, created_at) VALUES (?, NULL, 97, 'USDT', ?, ?, ?, 0, 1, '0', ?, 'unmatched', ?)`,
        )
        .bind(id, USDT, '0x5555555555555555555555555555555555555555', keccak256(toHex(id)), cents, now)
        .run();
    await deposit('d-stranger', 2_500);
    await deposit('d-dust', 1); // dust / address poisoning: not worth a message

    // The owner hasn't pressed Start in the bot yet: one try, then wait for the next run.
    tg.failSends = 5;
    tg.failError = new TelegramError('sendMessage', 400, 'Bad Request: chat not found');
    const tries = tg.attempts;
    const refused = await notify();
    expect(refused).toMatchObject({ ran: true, sent: 0 });
    expect(refused.error).toContain('chat not found');
    expect(tg.attempts - tries).toBe(1);
    tg.failSends = 0;

    let mark = tg.sent.length;
    await notify();
    const texts = tg.since(mark).map((s) => s.text);
    expect(texts.filter((t) => t.includes('提領失敗，已退回玩家餘額'))).toHaveLength(1);
    const failedMsg = texts.find((t) => t.includes('提領失敗'))!;
    expect(failedMsg).toContain('33.00 USDT → ');
    expect(failedMsg).toContain('原因：鏈上交易沒有成功');
    expect(failedMsg).toContain(`<a href="https://testnet.bscscan.com/tx/${hash}">查看交易</a>`);
    const stuck = texts.filter((t) => t.includes('提領卡住了'));
    expect(stuck).toHaveLength(1);
    expect(stuck[0]).toContain('出款 20 分鐘了還沒完成');
    const unknown = texts.filter((t) => t.includes('收到不明來源的儲值'));
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toContain('25.00 USDT，從 <a href="https://testnet.bscscan.com/address/0x5555555555555555555555555555555555555555">0x5555…5555</a>');

    mark = tg.sent.length;
    h.clock.now += MIN;
    await notify();
    expect(tg.since(mark)).toEqual([]); // nothing twice

    h.clock.now += 15 * MIN; // the never-sent one has been stuck for 16 minutes now
    await notify();
    const later = tg.since(mark, '提領卡住了');
    expect(later).toHaveLength(1);
    expect(later[0].text).toContain('狀況：送出時出錯，會自動重試：node down');
  });
});

describe('daily summary and switches', () => {
  it('sends the summary once a day from 09:00 Taiwan time', async () => {
    const day = Math.ceil(h.clock.now / (24 * HOUR)) * 24 * HOUR; // next 00:00 UTC = 08:00 in Taipei
    h.clock.now = day + 59 * MIN; // 08:59
    let mark = tg.sent.length;
    await notify();
    expect(tg.since(mark, '每日摘要')).toEqual([]);
    h.clock.now = day + HOUR; // 09:00
    await notify();
    h.clock.now += 10 * MIN;
    await notify();
    const sent = tg.since(mark, '每日摘要');
    expect(sent).toHaveLength(1);
    for (const part of ['過去 24 小時', '・儲值 ', '・出款 0 筆，0.00 USDT', '・待出款 ', '・玩家餘額合計 ', `・出款錢包 <a href="https://testnet.bscscan.com/address/${HOT}">`]) {
      expect(sent[0].text).toContain(part);
    }
    h.clock.now = day + 24 * HOUR + HOUR + MIN; // next day 09:01, turned off
    mark = tg.sent.length;
    await notify({ NOTIFY_DAILY: 'off' });
    expect(tg.since(mark, '每日摘要')).toEqual([]);
  });

  it('NOTIFY off: nothing is sent and the webhook is closed', async () => {
    expect(await notify({ NOTIFY: 'off' })).toEqual({ ran: false, sent: 0 });
    const off = new TestClient(h.app, { ...h.env, NOTIFY: 'off' }, '10.77.0.1');
    expect((await off.post('/api/telegram/webhook', command('/status'), { 'x-telegram-bot-api-secret-token': SECRET })).status).toBe(404);
    const noSecret = new TestClient(h.app, { ...h.env, TELEGRAM_WEBHOOK_SECRET: undefined }, '10.77.0.2');
    expect((await noSecret.post('/api/telegram/webhook', command('/status'), { 'x-telegram-bot-api-secret-token': '' })).status).toBe(404);
  });
});

describe('withdrawal addresses', () => {
  it('tells the owner once when a player adds one, with when it becomes usable', async () => {
    h.clock.now += 61_000;
    const { p } = await walletClient(carol);
    const dest = '0x8888888888888888888888888888888888888888';
    const r = await p.post('/api/wallet/withdraw-addresses', { address: dest, label: '<交易所>' });
    expect(r.status).toBe(200);
    let mark = tg.sent.length;
    await notify();
    const sent = tg.since(mark, '玩家新增了提領地址');
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`地址 <a href="https://testnet.bscscan.com/address/${dest}">${short(dest)}</a>（&lt;交易所&gt;）`);
    expect(sent[0].text).toContain(`錢包 <a href="https://testnet.bscscan.com/address/${carol.address}">`);
    expect(sent[0].text).toContain('起可以提領到這個地址');
    mark = tg.sent.length;
    h.clock.now += MIN;
    await notify();
    expect(tg.since(mark, '玩家新增了提領地址')).toEqual([]);
  });
});

describe('several networks', () => {
  const AMOY_USDT = '0x4444444444444444444444444444444444444444' as const;
  const DEST = '0x8888888888888888888888888888888888888888' as const;
  const AMOY = 'https://amoy.polygonscan.com';
  const BSC = 'https://testnet.bscscan.com';

  /** A chain whose node can go down. */
  class FlakyChain extends FakeChain {
    down = false;
    async tokenBalance(token: `0x${string}`, owner: `0x${string}`) {
      if (this.down) throw new Error('amoy node down');
      return super.tokenBalance(token, owner);
    }
    async nativeBalance(owner: `0x${string}`) {
      if (this.down) throw new Error('amoy node down');
      return super.nativeBalance(owner);
    }
  }

  let h2: Harness;
  let bsc: FakeChain;
  let amoy: FlakyChain;
  let tg2: FakeTelegram;
  let accountId: string;
  const ENV2 = { ...ENV, MONEY_CHAINS: JSON.stringify([{ chainId: 80002, tokens: [{ symbol: 'USDT', address: AMOY_USDT, decimals: 6 }] }]) };
  const chainFor = (s: { chainId: number }) => (s.chainId === 80002 ? amoy : bsc);
  const notify2 = () =>
    runNotifyJobs({ ...h2.env, HOT_WALLET_KEY: 'unused-by-fake' }, { now: () => h2.clock.now, chain: chainFor, telegram: () => tg2 });
  const hook2 = (update: unknown) => h2.client().post('/api/telegram/webhook', update, { 'x-telegram-bot-api-secret-token': SECRET });
  const state = async (key: string) => (await row(h2.db, `SELECT at FROM notify_state WHERE key = ?`, key))?.at ?? null;

  beforeAll(async () => {
    bsc = new FakeChain();
    amoy = new FlakyChain();
    tg2 = new FakeTelegram();
    h2 = await createHarness({ env: ENV2, deps: { chain: chainFor, telegram: () => tg2 } });
    bsc.setBalance(USDT, HOT, 1_000n * U);
    amoy.setBalance(AMOY_USDT, HOT, 20_000_000n); // 20 USDT (6 decimals)
    amoy.native.set(HOT.toLowerCase(), 10n ** 16n); // 0.01 POL: under 4 × 0.02, the fee needed to keep paying
    accountId = (await h2.client().boot()).id;
  });
  afterAll(async () => {
    await h2.dispose();
  });
  afterEach(() => {
    expect(tg2.badHtml).toEqual([]);
  });

  it('a review withdrawal on Polygon names Polygon and links there; the hot wallet is checked on Polygon with POL for fees', async () => {
    const now = h2.clock.now;
    await h2.db
      .prepare(
        `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, reason, created_at, updated_at)
         VALUES ('wamoy1', ?, 80002, 'USDT', ?, ?, 6000, '60000000', 'review', '超過自動出款金額', ?, ?)`,
      )
      .bind(accountId, AMOY_USDT, DEST, now, now)
      .run();
    expect(await notify2()).toMatchObject({ ran: true });
    const review = tg2.since(0, '提領等你核准');
    expect(review).toHaveLength(1);
    for (const part of ['<b>60.00 USDT</b>', '網路：Polygon', `<a href="${AMOY}/address/${DEST}">${short(DEST)}</a>`]) expect(review[0].text).toContain(part);
    expect(review[0].text).not.toContain(BSC);

    const short_ = tg2.since(0, '出款錢包不夠付');
    expect(short_).toHaveLength(1); // BNB Chain has enough
    for (const part of [
      '網路：Polygon',
      '・USDT：錢包有 20.00，等出款的要 60.00（差 40.00 USDT）',
      '・手續費 POL 只剩 0.0100（低於 0.0200 會停止出款）',
      `出款錢包 <a href="${AMOY}/address/${HOT}">`,
    ]) expect(short_[0].text).toContain(part);
    expect(short_[0].text).not.toContain('BNB');
    // Polygon's alerts are remembered apart from BNB Chain's (whose keys stay 'low:BNB', 'low:USDT').
    expect(await state('low:POL:80002')).toBe(h2.clock.now);
    expect(await state('low:USDT:80002')).toBe(h2.clock.now);
    expect(await state('low:BNB')).toBeNull();
    expect(await state('low:USDT')).toBeNull();

    // Approved with a tap: the edited message still names Polygon.
    await hook2(tap('approve:wamoy1', review[0].id));
    expect((await row(h2.db, `SELECT status FROM withdrawals WHERE id = 'wamoy1'`)).status).toBe('queued');
    expect(tg2.edits.at(-1)!.text).toContain('網路：Polygon');
    expect(tg2.edits.at(-1)!.text.endsWith('<b>已核准，下一分鐘出款</b>')).toBe(true);
  });

  it('unknown deposits and new withdrawal addresses on Polygon link to Polygon; /status shows every network', async () => {
    const now = h2.clock.now;
    const tx = keccak256(toHex('amoy-stranger'));
    await h2.db
      .prepare(
        `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, tx_hash, log_index, block_number, amount_raw,
           amount_cents, status, created_at) VALUES ('d-amoy', NULL, 80002, 'USDT', ?, ?, ?, 0, 1, '25000000', 2500, 'unmatched', ?)`,
      )
      .bind(AMOY_USDT, '0x5555555555555555555555555555555555555555', tx, now)
      .run();
    await h2.db
      .prepare(
        `INSERT INTO withdraw_addresses (account_id, chain_id, address, label, created_at, active_at) VALUES (?, 80002, ?, NULL, ?, ?)`,
      )
      .bind(accountId, DEST, now, now + 10 * MIN)
      .run();
    const mark = tg2.sent.length;
    await notify2();
    const [unknown] = tg2.since(mark, '收到不明來源的儲值');
    expect(unknown.text).toContain('網路：Polygon');
    expect(unknown.text).toContain(`<a href="${AMOY}/tx/${tx}">查看交易</a>`);
    const [added] = tg2.since(mark, '玩家新增了提領地址');
    expect(added.text).toContain(`地址 <a href="${AMOY}/address/${DEST}">`);
    expect(added.text).toContain('網路：Polygon');

    const before = tg2.sent.length;
    await hook2(command('/status'));
    const [status] = tg2.since(before);
    expect(status.text).toContain('<b>BNB Chain</b>\n・出款錢包');
    expect(status.text).toContain(`・出款錢包 <a href="${BSC}/address/${HOT}">${short(HOT)}</a>：USDT 1,000.00、BNB 0.1000`);
    expect(status.text).toContain(`<b>Polygon</b>\n・出款錢包 <a href="${AMOY}/address/${HOT}">${short(HOT)}</a>：USDT 20.00、POL 0.0100`);
  });

  it('a network whose node is down does not hold up the others', async () => {
    amoy.down = true;
    bsc.native.set(HOT.toLowerCase(), 10n ** 15n); // 0.001 BNB
    h2.clock.now += 7 * HOUR;
    const mark = tg2.sent.length;
    const run = await notify2();
    expect(run.error).toContain('80002');
    expect(run.error).toContain('amoy node down');
    const alerts = tg2.since(mark, '出款錢包不夠付');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].text).toContain('網路：BNB Chain');
    expect(alerts[0].text).toContain('・手續費 BNB 只剩 0.0010（低於 0.0005 會停止出款）');
    expect(alerts[0].text).toContain(`<a href="${BSC}/address/${HOT}">`);
    expect(await state('low:BNB')).toBe(h2.clock.now);

    const before = tg2.sent.length;
    await hook2(command('/status'));
    const [status] = tg2.since(before);
    expect(status.text).toContain('：USDT 1,000.00、BNB 0.0010');
    expect(status.text).toContain(`<b>Polygon</b>\n・出款錢包 <a href="${AMOY}/address/${HOT}">${short(HOT)}</a>：餘額暫時查不到`);
    amoy.down = false;
    bsc.native.delete(HOT.toLowerCase());
  });

  it('the daily summary lists the withdrawal wallet on every network', () => {
    const net = (chainId: number, shortName: string, explorer: string, nativeSymbol: string) => ({ chainId, shortName, explorer, nativeSymbol, testnet: true });
    const text = dailyText(net(97, 'BNB Chain', BSC, 'BNB'), Date.UTC(2026, 11, 13, 1), {
      deposits: 1, depositCents: 1_000, paid: 0, paidCents: 0, failed: 0, unmatched: 0, owedCents: 0, review: 0, playerCents: 1_000,
      hot: {
        address: HOT,
        networks: [
          { net: net(97, 'BNB Chain', BSC, 'BNB'), balances: { BNB: '0.1', USDT: '1000' } },
          { net: net(80002, 'Polygon', AMOY, 'POL'), balances: { POL: '0.5', USDT: '20' } },
        ],
      },
    });
    expect(text).toContain(`・出款錢包 ${short(HOT)}（每個網路都是這個地址）`);
    expect(text).toContain(`　<a href="${BSC}/address/${HOT}">BNB Chain</a>：USDT 1,000.00、BNB 0.1000`);
    expect(text).toContain(`　<a href="${AMOY}/address/${HOT}">Polygon</a>：USDT 20.00、POL 0.5000`);
  });
});

describe('a TRON network', () => {
  const NILE = 3448148188;
  const NILE_USDT = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
  const NILE_USDT_HEX = fromTron(NILE_USDT)!;
  const DEST = '0x8888888888888888888888888888888888888888' as const;
  const STRANGER = '0x5555555555555555555555555555555555555555' as const;
  const TRONSCAN = 'https://nile.tronscan.org';
  const BSC = 'https://testnet.bscscan.com';
  const T_HOT = toTron(HOT);
  const T_DEST = toTron(DEST);

  let h3: Harness;
  let bsc: FakeChain;
  let nile: FakeChain;
  let tg3: FakeTelegram;
  let guestId: string;
  const ENV3 = { ...ENV, MONEY_CHAINS: JSON.stringify([{ chainId: NILE, tokens: [{ symbol: 'USDT', address: NILE_USDT, decimals: 6 }] }]) };
  const chainFor = (s: { chainId: number }) => (s.chainId === NILE ? nile : bsc);
  const notify3 = () =>
    runNotifyJobs({ ...h3.env, HOT_WALLET_KEY: 'unused-by-fake' }, { now: () => h3.clock.now, chain: chainFor, telegram: () => tg3 });
  const hook3 = (update: unknown) => h3.client().post('/api/telegram/webhook', update, { 'x-telegram-bot-api-secret-token': SECRET });
  const state = async (key: string) => (await row(h3.db, `SELECT at FROM notify_state WHERE key = ?`, key))?.at ?? null;
  const withdrawalOn = (id: string, status: string, fields: { reason?: string; tx_hash?: string; done_at?: number } = {}) => {
    const now = h3.clock.now;
    return h3.db
      .prepare(
        `INSERT INTO withdrawals (id, account_id, chain_id, token, token_address, to_address, amount_cents, amount_raw, status, reason, tx_hash,
           created_at, updated_at, done_at) VALUES (?, ?, ?, 'USDT', ?, ?, 6000, '60000000', ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, guestId, NILE, NILE_USDT_HEX, DEST, status, fields.reason ?? null, fields.tx_hash ?? null, now, now, fields.done_at ?? null)
      .run();
  };

  beforeAll(async () => {
    bsc = new FakeChain();
    nile = new FakeChain();
    nile.id = NILE;
    tg3 = new FakeTelegram();
    h3 = await createHarness({ env: ENV3, deps: { chain: chainFor, telegram: () => tg3 } });
    bsc.setBalance(USDT, HOT, 1_000n * U);
    nile.setBalance(NILE_USDT_HEX, HOT, 20_000_000n); // 20 USDT (6 decimals)
    nile.native.set(HOT.toLowerCase(), 120_500_000n); // 120.5 TRX: under 4 × 50 TRX, the fee needed to keep paying
    nile.native.set(DEP.toLowerCase(), 1_500_000n); // 1.5 TRX
    guestId = (await h3.client().boot()).id;
  });
  afterAll(async () => {
    await h3.dispose();
  });
  afterEach(() => {
    expect(tg3.badHtml).toEqual([]);
  });

  it('a review withdrawal on TRON shows the "T…" address linked to Tronscan; the low-TRX alert counts TRX in 6 decimals', async () => {
    await withdrawalOn('wtron1', 'review', { reason: '超過自動出款金額' });
    await notify3();
    const [review] = tg3.since(0, '提領等你核准');
    for (const part of [
      '<b>60.00 USDT</b>',
      '網路：TRON',
      `<a href="${TRONSCAN}/#/address/${T_DEST}">${short(T_DEST)}</a>`,
    ]) expect(review.text).toContain(part);
    expect(review.text).not.toContain('0x');
    expect(review.text).not.toContain(BSC);

    const [low] = tg3.since(0, '出款錢包不夠付');
    for (const part of [
      '網路：TRON',
      '・USDT：錢包有 20.00，等出款的要 60.00（差 40.00 USDT）',
      '・手續費 TRX 只剩 120.50（低於 50.00 會停止出款）',
      `出款錢包 <a href="${TRONSCAN}/#/address/${T_HOT}">${short(T_HOT)}</a>`,
    ]) expect(low.text).toContain(part);
    expect(low.text).not.toContain('0x');
    expect(tg3.since(0, '出款錢包不夠付')).toHaveLength(1); // BNB Chain has enough
    // TRON's alerts are remembered apart; the main network's keys are untouched.
    expect(await state(`low:TRX:${NILE}`)).toBe(h3.clock.now);
    expect(await state(`low:USDT:${NILE}`)).toBe(h3.clock.now);
    expect(await state('low:BNB')).toBeNull();
    expect(await state('low:USDT')).toBeNull();

    // Approved with a tap: the edited message keeps the TRON address.
    await hook3(tap('approve:wtron1', review.id));
    expect((await row(h3.db, `SELECT status FROM withdrawals WHERE id = 'wtron1'`)).status).toBe('queued');
    expect(tg3.edits.at(-1)!.text).toContain(`<a href="${TRONSCAN}/#/address/${T_DEST}">`);
    expect(tg3.edits.at(-1)!.text.endsWith('<b>已核准，下一分鐘出款</b>')).toBe(true);
  });

  it('failed withdrawals and unknown deposits on TRON link the transaction on Tronscan without 0x', async () => {
    const hash = `0x${'ab'.repeat(32)}`;
    await withdrawalOn('wtron-failed', 'failed', { reason: '鏈上交易沒有成功', tx_hash: hash, done_at: h3.clock.now });
    const tx = keccak256(toHex('tron-stranger'));
    await h3.db
      .prepare(
        `INSERT INTO deposits (id, account_id, chain_id, token, token_address, from_address, tx_hash, log_index, block_number, amount_raw,
           amount_cents, status, created_at) VALUES ('d-tron', NULL, ?, 'USDT', ?, ?, ?, 0, 1, '25000000', 2500, 'unmatched', ?)`,
      )
      .bind(NILE, NILE_USDT_HEX, STRANGER, tx, h3.clock.now)
      .run();
    const mark = tg3.sent.length;
    await notify3();
    const [failed] = tg3.since(mark, '提領失敗');
    expect(failed.text).toContain(`60.00 USDT → <a href="${TRONSCAN}/#/address/${T_DEST}">${short(T_DEST)}</a>`);
    expect(failed.text).toContain(`<a href="${TRONSCAN}/#/transaction/${'ab'.repeat(32)}">查看交易</a>`);
    const [unknown] = tg3.since(mark, '收到不明來源的儲值');
    expect(unknown.text).toContain(`25.00 USDT，從 <a href="${TRONSCAN}/#/address/${toTron(STRANGER)}">${short(toTron(STRANGER))}</a>`);
    expect(unknown.text).toContain(`<a href="${TRONSCAN}/#/transaction/${tx.slice(2)}">查看交易</a>`);
  });

  it('a new TRON withdrawal address is shown as "T…"; the player\'s own wallet stays on the network they signed in with', async () => {
    h3.clock.now += 61_000;
    const p = h3.client();
    await p.boot();
    const n = await p.post('/api/auth/nonce', { address: carol.address, chainId: 97 });
    const v = await p.post('/api/auth/verify', { message: n.body.message, signature: await carol.signMessage({ message: n.body.message }) });
    expect(v.status).toBe(200);
    await h3.db
      .prepare(`INSERT INTO withdraw_addresses (account_id, chain_id, address, label, created_at, active_at) VALUES (?, ?, ?, NULL, ?, ?)`)
      .bind(v.body.account.id, NILE, DEST, h3.clock.now, h3.clock.now + 10 * MIN)
      .run();
    const mark = tg3.sent.length;
    await notify3();
    const [added] = tg3.since(mark, '玩家新增了提領地址');
    expect(added.text).toContain(`地址 <a href="${TRONSCAN}/#/address/${T_DEST}">${short(T_DEST)}</a>`);
    expect(added.text).toContain('網路：TRON');
    expect(added.text).toContain(`錢包 <a href="${BSC}/address/${carol.address}">${short(carol.address)}</a>`);
  });

  it('/status shows the TRON wallets as "T…" with TRX in 6 decimals; the daily summary names the TRON form', async () => {
    const before = tg3.sent.length;
    await hook3(command('/status'));
    const [status] = tg3.since(before);
    expect(status.text).toContain(`・出款錢包 <a href="${BSC}/address/${HOT}">${short(HOT)}</a>：USDT 1,000.00、BNB 0.1000`);
    expect(status.text).toContain(`<b>TRON</b>\n・出款錢包 <a href="${TRONSCAN}/#/address/${T_HOT}">${short(T_HOT)}</a>：USDT 20.00、TRX 120.50`);
    expect(status.text).toContain(`・儲值地址 <a href="${TRONSCAN}/#/address/${toTron(DEP)}">${short(toTron(DEP))}</a>：USDT 0.00、TRX 1.50`);

    const net = (chainId: number, shortName: string, explorer: string, nativeSymbol: string, tron = false) =>
      ({ chainId, shortName, explorer, nativeSymbol, testnet: true, ...(tron ? { family: 'tron' as const, nativeDecimals: 6 } : {}) });
    const text = dailyText(net(97, 'BNB Chain', BSC, 'BNB'), Date.UTC(2026, 11, 13, 1), {
      deposits: 0, depositCents: 0, paid: 0, paidCents: 0, failed: 0, unmatched: 0, owedCents: 0, review: 0, playerCents: 0,
      hot: {
        address: HOT,
        networks: [
          { net: net(97, 'BNB Chain', BSC, 'BNB'), balances: { BNB: '0.1', USDT: '1000' } },
          { net: net(NILE, 'TRON', TRONSCAN, 'TRX', true), balances: { TRX: '812.5', USDT: '20' } },
        ],
      },
    });
    expect(text).toContain(`・出款錢包 ${short(HOT)}（每個網路都是這個錢包）`);
    expect(text).toContain(`　<a href="${BSC}/address/${HOT}">BNB Chain</a>：USDT 1,000.00、BNB 0.1000`);
    expect(text).toContain(`　<a href="${TRONSCAN}/#/address/${T_HOT}">TRON</a>（${short(T_HOT)}）：USDT 20.00、TRX 812.50`);

    const sweeper = sweeperGasText(net(NILE, 'TRON', TRONSCAN, 'TRX', true), { address: HOT, have: '30000000', need: '35500000', waiting: 2 });
    expect(sweeper).toContain('・手續費 TRX 只剩 30.00，下一筆歸集要 35.50');
    expect(sweeper).toContain(`歸集錢包 <a href="${TRONSCAN}/#/address/${T_HOT}">${short(T_HOT)}</a>`);
  });
});
