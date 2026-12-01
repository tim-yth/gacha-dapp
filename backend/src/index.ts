import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { D1Database, KVNamespace } from '@cloudflare/workers-types';
import { calcEV, DEFAULT_TIERS } from './actuary';
import { adminRoutes } from './admin';
import { syncEvents } from './indexer';
import GEO from './geo-block.json';

export interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  RATE_LIMIT: KVNamespace;
  CHAIN_ID: string;
  CHAIN_NAME: string;
  POOL_CONTRACT: string;
  FRONTEND_ORIGIN: string;
  ADMIN_KEY?: string;
  BSC_RPC_URL?: string;
}

const app = new Hono<{ Bindings: Env }>();

function err(c: { json: (o: unknown, s: number) => Response }, code: string, message: string, next: string, status = 400) {
  return c.json({ ok: false, error: { code, message, next } }, status);
}

// CORS：只放行前端 origin（設定在 wrangler.toml 的 FRONTEND_ORIGIN）
app.use('*', async (c, next) => {
  const origin = c.env.FRONTEND_ORIGIN || '*';
  const mw = cors({ origin, allowMethods: ['GET', 'POST'], allowHeaders: ['Content-Type', 'Authorization'] });
  return mw(c, next);
});

// 地區封鎖（計劃書第 15 章）：CF-IPCountry + 錢包自我聲明；試玩版只記錄、不硬擋查詢類 API
app.use('/v1/*', async (c, next) => {
  const country = c.req.header('cf-ipcountry') || '';
  const blocked = (GEO as { blocked_countries: string[] }).blocked_countries;
  if (country && blocked.includes(country)) {
    return err(c, 'GEO_BLOCKED', `你所在的地區（${country}）受限，無法使用開局與回購功能。`, '可瀏覽卡池與說明頁。', 451);
  }
  await next();
});

// 速率限制：每錢包每分鐘 30 次寫入（KV 計數）
async function rateLimit(c: { env: Env }, key: string, limit = 30): Promise<boolean> {
  const now = Math.floor(Date.now() / 60000);
  const k = `rl:${key}:${now}`;
  const cur = Number((await c.env.RATE_LIMIT.get(k)) || 0);
  if (cur >= limit) return false;
  await c.env.RATE_LIMIT.put(k, String(cur + 1), { expirationTtl: 70 });
  return true;
}

app.get('/health', (c) => c.json({ ok: true, chain: c.env.CHAIN_NAME, time: Date.now() }));

app.get('/metrics', async (c) => {
  const plays = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM plays').first<{ n: number }>();
  const buybacks = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM buybacks WHERE status='done'").first<{ n: number }>();
  return c.json({ ok: true, plays: plays?.n ?? 0, buybacksDone: buybacks?.n ?? 0 });
});

// GET /v1/pools?chain=bsc&status=live
app.get('/v1/pools', async (c) => {
  const chain = c.req.query('chain') || 'bsc';
  const status = c.req.query('status') || 'live';
  const rows = await c.env.DB.prepare('SELECT * FROM pools WHERE chain_id = ? AND status = ?')
    .bind(chain, status).all();
  return c.json({ ok: true, chain_id: chain, pools: rows.results });
});

// GET /v1/pools/:id/cards
app.get('/v1/pools/:id/cards', async (c) => {
  const id = c.req.param('id');
  const cached = await c.env.CACHE.get(`pool-cards:${id}`);
  if (cached) return c.json(JSON.parse(cached));
  const rows = await c.env.DB.prepare('SELECT * FROM cards WHERE pool_id = ? ORDER BY buyback_price DESC')
    .bind(id).all();
  const body = { ok: true, pool_id: id, cards: rows.results };
  await c.env.CACHE.put(`pool-cards:${id}`, JSON.stringify(body), { expirationTtl: 30 });
  return c.json(body);
});

// GET /v1/plays/me?wallet=0x...
app.get('/v1/plays/me', async (c) => {
  const wallet = c.req.query('wallet') || '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) {
    return err(c, 'BAD_WALLET', '錢包地址格式不正確。', '請先連接錢包再查詢。');
  }
  const rows = await c.env.DB.prepare('SELECT * FROM plays WHERE user = ? ORDER BY created_at DESC LIMIT 100')
    .bind(wallet.toLowerCase()).all();
  return c.json({ ok: true, plays: rows.results });
});

// GET /v1/plays/:id/proof — Merkle Proof + VRF + 種子（鏈上可驗證）
app.get('/v1/plays/:id/proof', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM plays WHERE id = ?').bind(id).first();
  if (!row) return err(c, 'NOT_FOUND', '找不到這筆開局。', '檢查局號是否正確。', 404);
  return c.json({
    ok: true,
    proof: {
      play_id: row.id,
      tx_hash: row.tx_hash,
      vrf_request_id: row.vrf_request_id,
      random_value: row.random_value,
      game_seed_hash: row.game_seed_hash,
      game_seed_reveal: row.game_seed_reveal,
      verify_url: `https://testnet.bscscan.com/tx/${row.tx_hash ?? ''}`,
    },
  });
});

// POST /v1/redemptions — 實體兌換單（需錢包簽名驗證，試玩版先驗格式）
app.post('/v1/redemptions', async (c) => {
  const wallet = c.req.header('x-wallet') || '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) {
    return err(c, 'BAD_WALLET', '請先連接錢包。', '點右上「連接錢包」。');
  }
  if (!(await rateLimit(c, wallet))) {
    return err(c, 'RATE_LIMITED', '操作太頻繁，請稍後再試。', '等一分鐘後重試。', 429);
  }
  const body = (await c.req.json().catch(() => ({}))) as { token_id?: string; shipping_country?: string };
  if (!body.token_id || !body.shipping_country) {
    return err(c, 'BAD_REQUEST', '缺少 token_id 或 shipping_country。', '填寫完整兌換資料。');
  }
  const id = await c.env.DB.prepare(
    'INSERT INTO redemptions (token_id, user, shipping_country, status, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
  ).bind(body.token_id, wallet.toLowerCase(), body.shipping_country, 'created', Date.now()).first<{ id: number }>();
  return c.json({ ok: true, redemption_id: id?.id, note: '兌換單已建立；正式版需燒 / 鎖 NFT 後由倉庫出貨。' }, 201);
});

// GET /v1/treasury?chain=bsc — 金庫餘額與準備金比例（公開）
app.get('/v1/treasury', (c) => {
  const chain = c.req.query('chain') || 'bsc';
  const r = calcEV(10, DEFAULT_TIERS);
  return c.json({
    ok: true,
    chain_id: chain,
    // 正式版：此處讀 BuybackVault 合約餘額（鏈上）+ D1 對帳；試玩版回傳精算參數。
    reserve_policy: '每期開賣前金庫須存入 >= 全部卡回購總值 x 100%',
    ev_target: r.ev,
    house_edge: r.houseEdge,
    note: '金庫餘額以鏈上合約為準，本 API 只是索引；畫面須附 BscScan 連結。',
  });
});

app.route('/v1/admin', adminRoutes);

app.notFound((c) => err(c, 'NOT_FOUND', '沒有這個 API。', '檢查路徑是否正確。', 404));

export default {
  fetch: app.fetch,
  // Cron：每 5 分鐘同步鏈上 Event（計劃書第 13 章 Indexer）
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    ctx.waitUntil(syncEvents(env));
  },
};
