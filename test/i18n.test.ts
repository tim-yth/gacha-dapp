// API messages in the player's language (server/i18n.ts, server/i18n/*.json).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiErr, runEngine } from '../server/errors';
import type { Lang } from '../server/i18n';
import { displayName, langFrom, t } from '../server/i18n';
import en from '../server/i18n/en.json';
import zhHans from '../server/i18n/zh-Hans.json';
import { ENGINES } from '../shared/games/index';
import { createHarness } from './helpers';
import type { Harness } from './helpers';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DICTS: [string, Record<string, string>][] = [['zh-Hans', zhHans], ['en', en]];

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

const lang = (l: Lang) => ({ 'x-lang': l });

/** The engine error thrown by fn, as the API error the handler turns it into. */
function engineErr(fn: () => unknown): ApiErr {
  try {
    runEngine(fn);
  } catch (e) {
    if (e instanceof ApiErr) return e;
    throw e;
  }
  throw new Error('no error');
}

describe('which language', () => {
  it('x-lang first, then Accept-Language, else Traditional Chinese', () => {
    expect(langFrom(undefined, undefined)).toBe('zh-Hant');
    expect(langFrom('zh-Hant', undefined)).toBe('zh-Hant');
    expect(langFrom('zh-Hans', undefined)).toBe('zh-Hans');
    expect(langFrom('en', 'zh-TW')).toBe('en');
    expect(langFrom('zh-Hans', 'en-US')).toBe('zh-Hans');
    expect(langFrom('', 'zh-CN')).toBe('zh-Hans');
    for (const tag of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-SG', 'zh_TW']) expect(langFrom(undefined, tag)).toBe('zh-Hant');
    for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-HK']) expect(langFrom(undefined, tag)).toBe('zh-Hans');
    for (const tag of ['en-US', 'ja', 'fr-CH, fr;q=0.9, zh-TW;q=0.8']) expect(langFrom(undefined, tag)).toBe('en');
    expect(langFrom(undefined, 'en;q=0.5, zh-TW;q=0.9')).toBe('zh-Hant');
    expect(langFrom(undefined, 'zh-TW;q=0, zh-CN;q=0.3')).toBe('zh-Hans');
    expect(langFrom(undefined, '*')).toBe('zh-Hant');
  });
});

describe('error messages follow x-lang', () => {
  it('LIMIT with a value', async () => {
    const p = h.client();
    await p.boot();
    const message = async (headers?: Record<string, string>) => {
      const r = await p.post('/api/games/dice/start', { amount: 1000, params: { mult: 1234 } }, headers);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('LIMIT');
      return r.body.error.message;
    };
    expect(await message(lang('zh-Hant'))).toBe('這個玩法單局最高可下 810.37 USDT。');
    expect(await message(lang('zh-Hans'))).toBe('这个玩法单局最高可下 810.37 USDT。');
    expect(await message(lang('en'))).toBe('With these settings, the maximum bet per round is 810.37 USDT.');
    expect(await message()).toBe('這個玩法單局最高可下 810.37 USDT。');
    expect(await message({ 'accept-language': 'zh-CN,zh;q=0.9' })).toBe('这个玩法单局最高可下 810.37 USDT。');
    expect(await message({ 'accept-language': 'en-US,en;q=0.9' })).toBe('With these settings, the maximum bet per round is 810.37 USDT.');
    expect(await message({ 'x-lang': 'zh-Hant', 'accept-language': 'en-US' })).toBe('這個玩法單局最高可下 810.37 USDT。');
  });

  it('INSUFFICIENT_FUNDS', async () => {
    const p = h.client();
    await p.boot();
    const message = async (headers?: Record<string, string>) => {
      const r = await p.post('/api/games/dice/start', { amount: 100.01, params: { mult: 1 } }, headers);
      expect(r.status).toBe(402);
      expect(r.body.error.code).toBe('INSUFFICIENT_FUNDS');
      return r.body.error.message;
    };
    expect(await message(lang('zh-Hant'))).toBe('餘額不足，請調低金額或先儲值。');
    expect(await message(lang('zh-Hans'))).toBe('余额不足，请调低金额或先充值。');
    expect(await message(lang('en'))).toBe('Not enough balance. Lower the amount or deposit first.');
    expect(await message()).toBe('餘額不足，請調低金額或先儲值。');
  });

  it('a game engine message with a value in it (keno)', async () => {
    const p = h.client();
    await p.boot();
    const message = async (headers?: Record<string, string>) => {
      const r = await p.post('/api/games/keno/start', { amount: 1, params: { picks: [1, 2, 3, 4, 5, 6, 7, 8, 9] } }, headers);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('BAD_INPUT');
      return r.body.error.message;
    };
    expect(await message()).toBe('請選滿 10 個號碼（目前 9 個）。');
    expect(await message(lang('zh-Hans'))).toBe('请选满 10 个号码（目前 9 个）。');
    expect(await message(lang('en'))).toBe("Pick 10 numbers (you've picked 9).");
  });

  it('not found, bad JSON and errors thrown before a route runs', async () => {
    const p = h.client();
    expect((await p.get('/api/nope', lang('en'))).body.error.message).toBe("We couldn't find that.");
    expect((await p.get('/api/nope')).body.error.message).toBe('找不到這個項目。');
    const res = await h.app.request('/api/auth/nonce', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lang': 'zh-Hans', 'cf-connecting-ip': '10.200.0.1' }, body: '{' }, h.env);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe('数据格式不正确。');
    const cross = await p.post('/api/session', {}, { 'sec-fetch-site': 'cross-site', 'x-lang': 'en' });
    expect(cross.status).toBe(403);
    expect(cross.body.error.message).toBe('Please do this on the Voxa Bet website itself.');
  });
});

describe('blackjack engine messages', () => {
  let real: Harness;
  beforeAll(async () => {
    real = await createHarness({ deps: { engines: ENGINES } });
  });
  afterAll(async () => {
    await real.dispose();
  });

  it('the same bad() message in all three languages', async () => {
    const p = real.client();
    await p.boot();
    let id = '';
    for (let i = 0; i < 10 && !id; i++) {
      const r = await p.post('/api/games/blackjack/start', { amount: 1, params: { decks: 6 } });
      expect(r.status).toBe(200);
      if (!r.body.done) id = r.body.play.id;
    }
    expect(id).not.toBe('');
    const message = async (headers?: Record<string, string>) => {
      const r = await p.post(`/api/plays/${id}/act`, { action: { type: 'surrender' } }, headers);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('BAD_INPUT');
      return r.body.error.message;
    };
    expect(await message()).toBe('請選擇叫牌、停牌、加倍或分牌。');
    expect(await message(lang('zh-Hant'))).toBe('請選擇叫牌、停牌、加倍或分牌。');
    expect(await message(lang('zh-Hans'))).toBe('请选择要牌、停牌、加倍或分牌。');
    expect(await message(lang('en'))).toBe('Choose Hit, Stand, Double or Split.');
  });

  it('engine messages with values are matched to their templates', () => {
    const limbo = engineErr(() => ENGINES.limbo.parseParams({ target: 0.5 }));
    expect(limbo.messageIn('zh-Hant')).toBe(limbo.message);
    expect(limbo.messageIn('en')).toMatch(/^The target multiplier must be between [\d,]+\.\d\dx and [\d,]+\.\d\dx\.$/);
    expect(engineErr(() => ENGINES.dice.parseParams({ chance: 5 })).messageIn('zh-Hans')).toBe('胜率要是 10% 到 90% 之间的整数。');
    expect(engineErr(() => ENGINES.crash.parseParams({ target: 50 })).messageIn('en')).toBe('Auto cash-out must be between 1.01x and 19.99x.');
  });
});

describe('other player-facing text', () => {
  it('fail() vars: the default message is filled in, other languages use the template', () => {
    const e = new ApiErr(400, 'LIMIT', '每次最少提領 {amount} USDT。', undefined, { amount: '5.00' });
    expect(e.message).toBe('每次最少提領 5.00 USDT。');
    expect(e.messageIn('zh-Hans')).toBe('每次最少提现 5.00 USDT。');
    expect(e.messageIn('en')).toBe('The minimum withdrawal is 5.00 USDT.');
    expect(t('en', '這段話不在字典裡。')).toBe('這段話不在字典裡。');
  });

  it('network name and guest names', async () => {
    const net = async (headers?: Record<string, string>) => (await h.client().get('/api/config', headers)).body.config.network.name;
    expect(await net()).toBe('BNB Smart Chain 測試網');
    expect(await net(lang('zh-Hans'))).toBe('BNB Smart Chain 测试网');
    expect(await net(lang('en'))).toBe('BNB Smart Chain Testnet');

    const p = h.client();
    const first = (await p.post('/api/session', {}, lang('en'))).body.account.displayName as string;
    expect(first).toMatch(/^Guest \d{4}$/);
    const n = first.slice('Guest '.length);
    expect((await p.get('/api/me', lang('zh-Hans'))).body.account.displayName).toBe(`访客 ${n}`);
    expect((await p.get('/api/me')).body.account.displayName).toBe(`訪客 ${n}`);
    expect(displayName('en', '0x7a3f…9c2E')).toBe('0x7a3f…9c2E');
  });
});

describe('dictionaries', () => {
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

  it('have the same keys, and every {placeholder} of a key in its translation', () => {
    expect(Object.keys(zhHans).sort()).toEqual(Object.keys(en).sort());
    for (const [name, dict] of DICTS) {
      for (const [key, value] of Object.entries(dict)) {
        expect(typeof value === 'string' && value.trim() !== '', `${name}: ${key}`).toBe(true);
        expect(placeholders(value), `${name}: ${key}`).toEqual(placeholders(key));
      }
    }
  });

  it('English has no Chinese; Simplified has no Traditional-only characters', () => {
    for (const [key, value] of Object.entries(en)) expect(/[㐀-鿿]/.test(value), `en: ${key}`).toBe(false);
    const traditional = /[這請選擇錢們會還帳戶額網結開發現號碼數設項遊戲準備餘儲領頁進畫暫區賣頻幾試訪處動線過連確認簽單總錯顆層閒莊龍達贏幣種張個時對後無態狀換參與從類關]/;
    for (const [key, value] of Object.entries(zhHans)) expect(traditional.exec(value)?.[0], `zh-Hans: ${key}`).toBeUndefined();
  });

  // Every Chinese text players can get from the API must be translated. Code values (`${…}`) and
  // dictionary placeholders ({name}) compare equal.
  const shape = (s: string) => s.replace(/\$\{[^}]*\}|\{\w+\}/g, '{}');
  const KEYS = new Set(Object.keys(en).map(shape));
  /** Chinese text in server/** that players never get: operator notes on withdrawals and anchor batches. */
  const NOT_FOR_PLAYERS = new Set([
    '超過自動出款金額',
    '超過每日自動出款額度',
    '鏈上交易沒有成功',
    '出款沒有送出，已退回餘額',
    '送出時出錯，會自動重試：{}',
    '交易很久沒有上鏈，請人工確認',
    '這個幣已經不在出款清單',
    '出款錢包的幣不夠，補足後會自動繼續',
    '出款錢包的手續費（{}）不夠，補足後會自動繼續',
    '交易裡找不到這一批的紀錄',
    '交易沒有送出（順序號已被使用）',
    '上鏈錢包的手續費（BNB）不夠，補足後會自動繼續',
    '登入失敗太多次，請 10 分鐘後再試。',
    '歸集交易沒有上鏈，會重新歸集',
    '這筆提領的網路已經停用，不能出款；請按拒絕，錢會退回玩家餘額。',
    '金額和這個幣的小數位數對不上，請人工確認',
    '鏈上交易成功，但看不到這筆轉帳，請到區塊瀏覽器確認後再決定',
  ]);

  const tsFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const p = join(dir, d.name);
      if (d.isDirectory()) return tsFiles(p);
      return d.name.endsWith('.ts') && !d.name.endsWith('.test.ts') ? [p] : [];
    });
  /** String literals with Chinese in them, comments left out. */
  const chinese = (code: string): string[] =>
    [...code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
      .matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)]
      .map((m) => m[1] ?? m[2] ?? m[3] ?? '')
      .filter((s) => /[一-鿿]/.test(s));

  it('cover every Chinese text in server/**', () => {
    const missing: string[] = [];
    let count = 0;
    // server/notify/ only talks to the owner in Telegram (always Traditional Chinese), never to players.
    // server/admin-*.ts answers only the operator dashboard (/admin, Traditional Chinese only).
    const ownerOnly = join(ROOT, 'server', 'notify');
    const dashboard = join(ROOT, 'server', 'admin-');
    for (const file of tsFiles(join(ROOT, 'server')).filter((f) => !f.startsWith(ownerOnly) && !f.startsWith(dashboard))) {
      for (const s of chinese(readFileSync(file, 'utf8'))) {
        count++;
        if (!KEYS.has(shape(s)) && !NOT_FOR_PLAYERS.has(shape(s))) missing.push(`${file.slice(ROOT.length)}: ${s}`);
      }
    }
    expect(count).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });

  it('cover every engine error message (bad() and EngineError) in shared/', () => {
    const missing: string[] = [];
    let count = 0;
    for (const file of [...tsFiles(join(ROOT, 'shared', 'games')), join(ROOT, 'shared', 'engine.ts')]) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const line of code.split('\n')) {
        if (!/\bbad\(|\bEngineError\(/.test(line)) continue;
        for (const s of chinese(line)) {
          count++;
          if (!KEYS.has(shape(s))) missing.push(`${file.slice(ROOT.length)}: ${s}`);
        }
      }
    }
    expect(count).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });
});
