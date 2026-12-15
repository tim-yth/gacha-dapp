// Hono app for /api (Cloudflare Pages Functions, see functions/api/[[route]].ts).
// createApp(overrides) lets tests inject engines, the crash timing and the clock.
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { GameId } from '../shared/catalog';
import { isGameId } from '../shared/catalog';
import * as crashModule from '../shared/games/crash';
import { ENGINES } from '../shared/games/index';
import { meResponse } from './accounts';
import { adminAudit, adminReport, requireAdmin, setPaused } from './admin';
import { mountAdminRoutes } from './admin-routes';
import { googleSignIn, logout, siweNonce, siweVerify } from './auth';
import { viemContractSignature } from './signin-check';
import { fetchGoogleKeys } from './google';
import { cardSummary, keepCards, listCards, sellCards } from './cards';
import { configDto, isPaused, LIMITS } from './config';
import type { AppEnv, C, CrashTiming, Deps } from './env';
import { ApiErr, fail, MSG } from './errors';
import { fairnessDto, parseClientSeed, rotateSeeds } from './fairness';
import { requestLang, t } from './i18n';
import { winFeed } from './feed';
import { enforceGeo, recordCountry } from './geo';
import { confirmAdult, limitsDto, pauseSelf, setLimits } from './limits';
import { listPlays, playDetail } from './plays';
import { enforceAccount } from './ratelimit';
import { moneyChain } from './money/clients';
import { moneyAllowed, moneySettings, networkSettings, showAddress } from './money/config';
import type { MoneyCtx } from './money/deposits';
import { addWithdrawAddress, ensureDepositAddress, listWithdrawAddresses, personalAddressesOn, removeWithdrawAddress } from './money/addresses';
import { checkPendingReports, isTxHash, listDeposits, pendingReportChains, reportDeposit } from './money/deposits';
import { moneyReport } from './money/report';
import { approveWithdrawal, cancelWithdrawal, listWithdrawals, networkGone, rejectWithdrawal, requestWithdrawal, wagerDueCents } from './money/withdrawals';
import { telegramClient } from './notify/telegram';
import { telegramWebhook } from './notify/webhook';
import { usdt } from './util';
import { activeRounds, advanceRound, settleDue, startRound, waitRound } from './rounds';
import { clientIp, createGuestSession, findSession, renewSession, requireAccount } from './session';
import { claimFaucet, listLedger } from './wallet';

/** crashMultAt / crashMsFor from the crash engine module, once it exports them. */
export function crashTimingFrom(mod: unknown): CrashTiming | null {
  const m = mod as { crashMultAt?: unknown; crashMsFor?: unknown } | null;
  if (!m || typeof m.crashMultAt !== 'function' || typeof m.crashMsFor !== 'function') return null;
  return { multAt: m.crashMultAt as (ms: number) => number, msFor: m.crashMsFor as (mult: number) => number };
}

export function defaultDeps(): Deps {
  return {
    engines: ENGINES,
    crash: crashTimingFrom(crashModule),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    waitMaxMs: 55_000,
    waitPollMs: 1_000,
    chain: moneyChain,
    telegram: (token) => telegramClient(token),
    googleKeys: fetchGoogleKeys,
    contractSignature: viemContractSignature,
  };
}

const MAX_BODY = 16_384;

async function readBody(c: C): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.length > MAX_BODY) fail(400, 'BAD_INPUT', MSG.badJson);
  if (!text.trim()) return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail(400, 'BAD_INPUT', MSG.badJson);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'BAD_INPUT', MSG.badJson);
  return value as Record<string, unknown>;
}

function gameParam(c: C): GameId {
  const game = c.req.param('game');
  if (!isGameId(game)) fail(404, 'NOT_FOUND', MSG.gameNotFound);
  return game;
}

function idParam(c: C): string {
  const id = c.req.param('id') ?? '';
  if (!id || id.length > 64) fail(404, 'NOT_FOUND', MSG.playNotFound);
  return id;
}

/** ActRequest.step: optional (older pages don't send it), otherwise a whole number ≥ 0. */
function parseStep(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0) fail(400, 'BAD_INPUT', MSG.badJson);
  return raw;
}

/** Money context for this request on the main network, or on `chainId` when given (403 when deposits and
 *  withdrawals are turned off, 400 for a network that isn't set up). The website never holds the hot wallet key. */
function moneyCtx(c: C, chainId?: unknown): MoneyCtx {
  const main = moneySettings(c.env);
  if (!main) fail(403, 'FORBIDDEN', MSG.moneyOff);
  const settings = chainId === undefined || chainId === null ? main : typeof chainId === 'number' ? networkSettings(main, chainId) : null;
  if (!settings) fail(400, 'BAD_INPUT', '這個網路目前不能儲值或提領。');
  return { db: c.env.DB, settings, chain: c.var.deps.chain(settings), now: c.var.deps.now };
}

/** The same request context on another network. */
function onNetwork(c: C, m: MoneyCtx, chainId: number): MoneyCtx {
  const settings = networkSettings(m.settings, chainId)!;
  return settings === m.settings ? m : { ...m, settings, chain: c.var.deps.chain(settings) };
}

async function balanceCents(db: D1Database, accountId: string): Promise<number> {
  const r = await db.prepare(`SELECT balance_cents FROM accounts WHERE id = ?`).bind(accountId).first<{ balance_cents: number }>();
  return r?.balance_cents ?? 0;
}

/** A player's own money setting change, for the operator's audit log (/admin › 系統). */
async function playerAudit(c: C, accountId: string, action: string, detail: Record<string, unknown>): Promise<void> {
  await c.env.DB.prepare(`INSERT INTO audit_logs (actor, action, detail_json, ip, created_at) VALUES ('player', ?, ?, ?, ?)`)
    .bind(action, JSON.stringify({ account: accountId, ...detail }), clientIp(c), c.var.deps.now())
    .run()
    .catch((e) => console.error('[money] audit', e instanceof Error ? e.message : e));
}

async function limitRounds(c: C, accountId: string): Promise<void> {
  await enforceAccount(c.env.DB, 'round', accountId, LIMITS.roundRequests, c.var.deps.now(), MSG.rateLimited);
}

/** A write sent by another site (a form or script posting to the API from elsewhere — it could
 *  swap or clear a guest's session cookie). Browsers say where a request comes from in
 *  Sec-Fetch-Site, older ones in Origin; requests without either aren't from a browser page. */
function crossSite(c: C): boolean {
  const m = c.req.method;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  const site = c.req.header('sec-fetch-site');
  if (site) return site !== 'same-origin' && site !== 'none';
  const origin = c.req.header('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(c.req.url).host;
  } catch {
    return true; // Origin: null
  }
}

export function createApp(overrides: Partial<Deps> = {}) {
  const deps: Deps = { ...defaultDeps(), ...overrides };
  const app = new Hono<AppEnv>().basePath('/api');

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    c.header('cache-control', 'no-store');
    if (crossSite(c)) fail(403, 'FORBIDDEN', MSG.crossSite);
    await next();
  });

  // Error messages go out in the player's language (x-lang, else Accept-Language; server/i18n.ts).
  app.onError((err, c) => {
    const lang = requestLang(c);
    if (err instanceof ApiErr) {
      return c.json({ ...err.extra, ok: false, error: { code: err.code, message: err.messageIn(lang) } }, err.status as ContentfulStatusCode);
    }
    if (err instanceof HTTPException && err.status < 500) {
      return c.json({ ok: false, error: { code: 'BAD_INPUT', message: t(lang, MSG.badJson) } }, err.status as ContentfulStatusCode);
    }
    console.error('[api]', c.req.method, c.req.path, err);
    return c.json({ ok: false, error: { code: 'INTERNAL', message: t(lang, MSG.internal) } }, 500);
  });

  app.notFound((c) => c.json({ ok: false, error: { code: 'NOT_FOUND', message: t(requestLang(c), MSG.notFound) } }, 404));

  // ---------- config & session ----------

  app.get('/config', async (c) => c.json({ ok: true, config: configDto(c.env, await isPaused(c.env.DB), requestLang(c)) }));

  app.get('/me', async (c) => {
    const session = await findSession(c);
    if (!session) fail(401, 'NO_SESSION', MSG.noSession);
    await Promise.all([renewSession(c, session), recordCountry(c, session.account), settleDue(c, session.account.id)]);
    return c.json(await meResponse(c, session.account.id));
  });

  app.post('/session', async (c) => {
    const session = await findSession(c);
    if (session) {
      await Promise.all([renewSession(c, session), recordCountry(c, session.account), settleDue(c, session.account.id)]);
      return c.json(await meResponse(c, session.account.id));
    }
    const account = await createGuestSession(c);
    return c.json(await meResponse(c, account.id));
  });

  // ---------- rounds ----------

  app.post('/games/:game/start', async (c) => {
    const game = gameParam(c);
    enforceGeo(c);
    const account = await requireAccount(c);
    const body = await readBody(c);
    await limitRounds(c, account.id);
    if (await isPaused(c.env.DB)) fail(503, 'PAUSED', MSG.paused);
    return c.json(await startRound(c, account.id, game, body));
  });

  app.get('/plays/active', async (c) => {
    const account = await requireAccount(c);
    const game = c.req.query('game') || undefined;
    if (game !== undefined && !isGameId(game)) fail(400, 'BAD_INPUT', MSG.gameNotFound);
    return c.json({ ok: true, rounds: await activeRounds(c, account.id, game) });
  });

  app.get('/plays', async (c) => c.json(await listPlays(c, (await requireAccount(c)).id)));

  app.post('/plays/:id/act', async (c) => {
    const id = idParam(c);
    enforceGeo(c);
    const account = await requireAccount(c);
    const body = await readBody(c);
    await limitRounds(c, account.id);
    return c.json(await advanceRound(c, account.id, id, body.action, 'player', parseStep(body.step)));
  });

  app.get('/plays/:id/wait', async (c) => {
    const id = idParam(c);
    const account = await requireAccount(c);
    await limitRounds(c, account.id);
    return c.json(await waitRound(c, account.id, id));
  });

  app.get('/plays/:id', async (c) => c.json(await playDetail(c, (await requireAccount(c)).id, idParam(c))));

  // ---------- cards ----------

  app.get('/cards', async (c) => c.json(await listCards(c, (await requireAccount(c)).id)));

  app.get('/cards/summary', async (c) => c.json(await cardSummary(c, (await requireAccount(c)).id)));

  app.post('/cards/sell', async (c) => {
    enforceGeo(c);
    const account = await requireAccount(c);
    return c.json(await sellCards(c, account.id, await readBody(c)));
  });

  app.post('/cards/keep', async (c) => {
    const account = await requireAccount(c);
    return c.json(await keepCards(c, account.id, await readBody(c)));
  });

  // ---------- wallet sign-in ----------

  app.post('/auth/nonce', async (c) => c.json(await siweNonce(c, await readBody(c))));

  app.post('/auth/verify', async (c) => c.json(await siweVerify(c, await readBody(c))));

  app.post('/auth/google', async (c) => c.json(await googleSignIn(c, await readBody(c))));

  app.post('/auth/logout', async (c) => {
    await logout(c);
    return c.json({ ok: true });
  });

  // ---------- fairness ----------

  app.get('/fairness', async (c) => {
    const account = await requireAccount(c);
    return c.json({ ok: true, fairness: await fairnessDto(c, account.id) });
  });

  app.post('/fairness/client-seed', async (c) => {
    const account = await requireAccount(c);
    const clientSeed = parseClientSeed((await readBody(c)).clientSeed);
    return c.json(await rotateSeeds(c, account.id, clientSeed));
  });

  app.post('/fairness/rotate', async (c) => c.json(await rotateSeeds(c, (await requireAccount(c)).id)));

  // ---------- wallet (test credits) & feed ----------

  app.post('/wallet/faucet', async (c) => c.json(await claimFaucet(c, (await requireAccount(c)).id)));

  app.get('/wallet/ledger', async (c) => c.json(await listLedger(c, (await requireAccount(c)).id)));

  app.get('/feed/wins', async (c) => c.json(await winFeed(c)));

  // ---------- responsible play (server/limits.ts) ----------

  app.get('/limits', async (c) => c.json({ ok: true, limits: await limitsDto(c, (await requireAccount(c)).id) }));

  app.post('/limits/adult', async (c) => {
    const account = await requireAccount(c);
    await confirmAdult(c, account.id);
    return c.json({ ok: true, limits: await limitsDto(c, account.id) });
  });

  app.post('/limits', async (c) => {
    const account = await requireAccount(c);
    await setLimits(c, account.id, await readBody(c));
    return c.json({ ok: true, limits: await limitsDto(c, account.id) });
  });

  app.post('/limits/pause', async (c) => {
    const account = await requireAccount(c);
    await pauseSelf(c, account.id, await readBody(c));
    return c.json({ ok: true, limits: await limitsDto(c, account.id) });
  });

  // ---------- money (on-chain deposits and withdrawals, server/money/) ----------

  app.get('/wallet/money', async (c) => {
    const account = await requireAccount(c);
    const m = moneyCtx(c);
    await enforceAccount(c.env.DB, 'money-read', account.id, LIMITS.moneyReads, m.now(), MSG.rateLimited);
    const allowed = moneyAllowed(m.settings, account);
    const nets = m.settings.networks.map((n) => onNetwork(c, m, n.chainId));
    if (allowed) {
      // A chain hiccup must not break the list; the cron checks again.
      const chains = await pendingReportChains(c.env.DB, account.id);
      await Promise.all(
        nets.filter((n) => chains.includes(n.settings.chainId)).map((n) => checkPendingReports(n, account.id).catch((e) => console.error('[money] pending', e))),
      );
    }
    const networks = await Promise.all(
      nets.map(async (n) => ({
        chainId: n.settings.chainId,
        depositAddress: await (allowed && personalAddressesOn(n) ? ensureDepositAddress(n, account.id) : Promise.resolve(null)).then((a) => a && showAddress(n.settings, a)),
        withdrawAddresses: await listWithdrawAddresses(n, account),
      })),
    );
    const [{ deposits, pending }, withdrawals, cents, due] = await Promise.all([
      listDeposits(m, account.id),
      listWithdrawals(m, account.id),
      balanceCents(c.env.DB, account.id),
      wagerDueCents(m, account.id),
    ]);
    // depositAddress and withdrawAddresses: the main network's, for clients from before there were more networks.
    const main = networks[0];
    return c.json({
      ok: true, allowed, balance: usdt(cents), deposits, pending, withdrawals,
      depositAddress: main.depositAddress, withdrawAddresses: main.withdrawAddresses, wagerDue: usdt(due), networks,
    });
  });

  app.post('/wallet/deposits', async (c) => {
    enforceGeo(c);
    const account = await requireAccount(c);
    const body = await readBody(c);
    const m = moneyCtx(c, body.chainId);
    if (!moneyAllowed(m.settings, account)) fail(403, 'FORBIDDEN', MSG.moneyAccount);
    if (!isTxHash(body.txHash)) fail(400, 'BAD_INPUT', '這筆轉帳的編號不正確。');
    await enforceAccount(c.env.DB, 'money-write', account.id, LIMITS.moneyWrites, m.now(), MSG.rateLimited);
    const r = await reportDeposit(m, account.id, body.txHash);
    return c.json({ ok: true, status: r.status, credited: r.credited, balance: usdt(await balanceCents(c.env.DB, account.id)) });
  });

  app.post('/wallet/withdraw-addresses', async (c) => {
    const account = await requireAccount(c);
    const body = await readBody(c);
    const m = moneyCtx(c, body.chainId);
    if (!moneyAllowed(m.settings, account)) fail(403, 'FORBIDDEN', MSG.moneyAccount);
    await enforceAccount(c.env.DB, 'money-write', account.id, LIMITS.moneyWrites, m.now(), MSG.rateLimited);
    const added = await addWithdrawAddress(m, account, body.address, body.label, c.env.HOT_WALLET_ADDRESS);
    // The owner is told in Telegram by the cron (notify/jobs.ts).
    if (added) await playerAudit(c, account.id, 'withdraw_address_add', { address: added, chainId: m.settings.chainId });
    return c.json({ ok: true, chainId: m.settings.chainId, addresses: await listWithdrawAddresses(m, account) });
  });

  app.post('/wallet/withdraw-addresses/remove', async (c) => {
    const account = await requireAccount(c);
    const body = await readBody(c);
    const m = moneyCtx(c, body.chainId);
    await enforceAccount(c.env.DB, 'money-write', account.id, LIMITS.moneyWrites, m.now(), MSG.rateLimited);
    const removed = await removeWithdrawAddress(m, account, body.address);
    await playerAudit(c, account.id, 'withdraw_address_remove', { address: removed, chainId: m.settings.chainId });
    return c.json({ ok: true, chainId: m.settings.chainId, addresses: await listWithdrawAddresses(m, account) });
  });

  app.post('/wallet/withdrawals', async (c) => {
    enforceGeo(c);
    const account = await requireAccount(c);
    const body = await readBody(c);
    const m = moneyCtx(c, body.chainId);
    await enforceAccount(c.env.DB, 'money-write', account.id, LIMITS.moneyWrites, m.now(), MSG.rateLimited);
    const r = await requestWithdrawal(m, account, body.token, body.amount, body.toAddress, c.env.HOT_WALLET_ADDRESS);
    return c.json({ ok: true, withdrawal: r.withdrawal, balance: usdt(r.balanceCents) });
  });

  app.post('/wallet/withdrawals/:id/cancel', async (c) => {
    const id = idParam(c);
    const account = await requireAccount(c);
    const m = moneyCtx(c);
    await enforceAccount(c.env.DB, 'money-write', account.id, LIMITS.moneyWrites, m.now(), MSG.rateLimited);
    const r = await cancelWithdrawal(m, account.id, id);
    return c.json({ ok: true, withdrawal: r.withdrawal, balance: usdt(r.balanceCents) });
  });

  // ---------- operator ----------

  app.get('/admin/money', async (c) => {
    await requireAdmin(c);
    return c.json(await moneyReport(moneyCtx(c), c.env.HOT_WALLET_ADDRESS, (s) => c.var.deps.chain(s)));
  });

  app.post('/admin/withdrawals/:id/approve', async (c) => {
    await requireAdmin(c);
    const id = idParam(c);
    const m = moneyCtx(c);
    const w = await m.db.prepare(`SELECT chain_id FROM withdrawals WHERE id = ?`).bind(id).first<{ chain_id: number }>();
    if (w && networkGone(m, w)) fail(409, 'BAD_INPUT', '這筆提領的網路已經停用，不能出款；請按拒絕，錢會退回玩家餘額。');
    const ok = await approveWithdrawal(m, id);
    if (!ok) fail(409, 'BAD_INPUT', '這筆提領不在等待確認的狀態。');
    await adminAudit(c, 'withdrawal_approve', { withdrawal: id });
    return c.json({ ok: true });
  });

  app.post('/admin/withdrawals/:id/reject', async (c) => {
    await requireAdmin(c);
    const body = await readBody(c);
    const reason = typeof body.reason === 'string' ? body.reason.slice(0, 200) : null;
    const id = idParam(c);
    const ok = await rejectWithdrawal(moneyCtx(c), id, reason);
    if (!ok) fail(409, 'BAD_INPUT', '這筆提領已經開始出款或已結束。');
    await adminAudit(c, 'withdrawal_reject', { withdrawal: id, reason });
    return c.json({ ok: true });
  });

  app.get('/admin/report', async (c) => {
    await requireAdmin(c);
    return c.json(await adminReport(c));
  });

  app.post('/admin/pause', async (c) => {
    await requireAdmin(c);
    return c.json(await setPaused(c, await readBody(c)));
  });

  // Operator dashboard reads (server/admin-routes.ts).
  mountAdminRoutes(app);

  // ---------- Telegram (owner's buttons and commands, server/notify/webhook.ts) ----------

  app.post('/telegram/webhook', (c) => telegramWebhook(c));

  return app;
}

export type App = ReturnType<typeof createApp>;
