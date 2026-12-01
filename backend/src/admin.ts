import { Hono } from 'hono';
import type { Env } from './index';

// 管理後台 API（計劃書第 13 章）：Admin Key + 角色檢查，所有寫入進 audit_logs。
// 正式版：Admin Key 改為錢包簽名 + 多簽地址白名單；此處為最小可用實作。
export const adminRoutes = new Hono<{ Bindings: Env }>();

adminRoutes.use('*', async (c, next) => {
  const key = c.req.header('x-admin-key') || '';
  if (!c.env.ADMIN_KEY || key !== c.env.ADMIN_KEY) {
    return c.json({ ok: false, error: { code: 'FORBIDDEN', message: '管理員權限不足。', next: '請用管理員金鑰登入。' } }, 403);
  }
  await next();
});

async function audit(env: Env, actor: string, action: string, target: string, before: unknown, after: unknown, ip: string) {
  await env.DB.prepare(
    'INSERT INTO audit_logs (actor, action, target, before_json, after_json, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(actor, action, target, JSON.stringify(before), JSON.stringify(after), ip, Date.now()).run();
}

// POST /v1/admin/pools/:id/lock — 鎖池（寫 Merkle Root 後唯讀）
adminRoutes.post('/pools/:id/lock', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as { merkle_root?: string };
  if (!body.merkle_root || !/^0x[0-9a-fA-F]{64}$/.test(body.merkle_root)) {
    return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'merkle_root 格式不正確。', next: '傳入 0x 開頭 64 位雜湊。' } }, 400);
  }
  const before = await c.env.DB.prepare('SELECT * FROM pools WHERE id = ?').bind(id).first();
  if (!before) return c.json({ ok: false, error: { code: 'NOT_FOUND', message: '找不到此期卡池。', next: '檢查期數 id。' } }, 404);
  if (before.status !== 'draft') {
    return c.json({ ok: false, error: { code: 'ALREADY_LOCKED', message: '此期已鎖池，不可再改。', next: '要改請開新的一期。' } }, 409);
  }
  await c.env.DB.prepare("UPDATE pools SET merkle_root = ?, status = 'locked' WHERE id = ?")
    .bind(body.merkle_root, id).run();
  await audit(c.env, 'admin', 'lock_pool', id, before, { merkle_root: body.merkle_root }, c.req.header('cf-connecting-ip') || '');
  return c.json({ ok: true, pool_id: id, status: 'locked' });
});

// POST /v1/admin/pools/:id/pause — 緊急暫停
adminRoutes.post('/pools/:id/pause', async (c) => {
  const id = c.req.param('id');
  const before = await c.env.DB.prepare('SELECT * FROM pools WHERE id = ?').bind(id).first();
  if (!before) return c.json({ ok: false, error: { code: 'NOT_FOUND', message: '找不到此期卡池。', next: '檢查期數 id。' } }, 404);
  await c.env.DB.prepare("UPDATE pools SET status = 'paused' WHERE id = ?").bind(id).run();
  await audit(c.env, 'admin', 'pause_pool', id, before, { status: 'paused' }, c.req.header('cf-connecting-ip') || '');
  return c.json({ ok: true, pool_id: id, status: 'paused' });
});

// GET /v1/admin/report/daily — 日報表：開局數、實際 RTP、回購率
adminRoutes.get('/report/daily', async (c) => {
  const plays = await c.env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total FROM plays').first<{ n: number; total: number }>();
  const bb = await c.env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(price),0) AS total FROM buybacks WHERE status='done'").first<{ n: number; total: number }>();
  const total = plays?.total ?? 0;
  const rtp = total > 0 ? Math.round(((bb?.total ?? 0) / total) * 10000) / 10000 : 0;
  return c.json({
    ok: true,
    plays: plays?.n ?? 0,
    turnover: total,
    buybacksDone: bb?.n ?? 0,
    buybackTotal: bb?.total ?? 0,
    actualRtp: rtp,
    note: 'RTP = 實際回購總額 / 開局總額；正式版以鏈上數據為準。',
  });
});
