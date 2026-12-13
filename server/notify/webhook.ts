// POST /api/telegram/webhook: Telegram delivers the owner's button taps and commands here.
//   - Only requests carrying X-Telegram-Bot-Api-Secret-Token = TELEGRAM_WEBHOOK_SECRET count (else 403;
//     404 while NOTIFY is off or the secret isn't set).
//   - Only the owner (TELEGRAM_OWNER_ID) in their private chat with the bot is listened to; everything
//     else gets an empty 200, so Telegram doesn't send it again.
//   - Buttons approve:<id> / reject:<id> → approveWithdrawal / rejectWithdrawal (on the withdrawal's
//     network), then the message is edited to show what happened (and loses its buttons).
//   - /status: the numbers of GET /api/admin/money, short, with the wallets on every network.
//     /pending: withdrawals waiting for review, each with its network and buttons.
// Telegram sends neither Origin nor Sec-Fetch-Site, so the cross-site write guard lets it through.
import type { C } from '../env';
import { fail, MSG } from '../errors';
import { moneySettings, networkSettings } from '../money/config';
import type { MoneyCtx } from '../money/deposits';
import { moneyReport, onNetworkOf } from '../money/report';
import type { WithdrawalRow } from '../money/withdrawals';
import { approveWithdrawal, networkGone, rejectWithdrawal } from '../money/withdrawals';
import { clientIp } from '../session';
import { sha256Hex } from '../util';
import { notifySettings } from './config';
import { loadWithdrawal, netById, netOf, playerTotals } from './data';
import {
  alreadyHandled, esc, HELP_TEXT, MONEY_OFF, NONE_PENDING, RESULT_APPROVED, RESULT_REJECTED, reviewButtons, reviewText, statusText, withResult,
} from './format';
import type { Keyboard, TelegramClient } from './telegram';
import { notModified } from './telegram';

/** Telegram updates are a few kilobytes; anything much larger isn't one. */
const MAX_UPDATE = 65_536;
/** /pending lists at most this many (one message each). */
const PENDING_LIST = 10;

interface TgChat {
  id?: number;
}
interface TgMessage {
  message_id?: number;
  chat?: TgChat;
  from?: { id?: number };
  text?: string;
}
interface TgCallbackQuery {
  id?: string;
  from?: { id?: number };
  message?: TgMessage;
  data?: string;
}
interface TgUpdate {
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

interface Hook {
  c: C;
  tg: TelegramClient;
  owner: string;
  money: MoneyCtx | null;
}

/** Same length-independent comparison as the admin key. */
function sameSecret(given: string, expected: string): boolean {
  const a = sha256Hex(`telegram:${given}`);
  const b = sha256Hex(`telegram:${expected}`);
  let diff = given.length > 0 ? 0 : 1;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const isOwner = (owner: string, id: unknown) => typeof id === 'number' && Number.isSafeInteger(id) && String(id) === owner;

function moneyCtx(c: C): MoneyCtx | null {
  const settings = moneySettings(c.env);
  return settings && { db: c.env.DB, settings, chain: c.var.deps.chain(settings), now: c.var.deps.now };
}

const log = (what: string, e: unknown) => console.error('[telegram]', what, e instanceof Error ? e.message : e);

/** Done is done: a failed log write must not turn the answer into an error. */
async function audit(h: Hook, action: string, id: string): Promise<void> {
  await h.c.env.DB
    .prepare(`INSERT INTO audit_logs (actor, action, detail_json, ip, created_at) VALUES ('telegram', ?, ?, ?, ?)`)
    .bind(action, JSON.stringify({ withdrawal: id, by: h.owner }), clientIp(h.c), h.c.var.deps.now())
    .run()
    .catch((e) => log('audit', e));
}

/** `m` on any network: the message names the withdrawal's own network and links to its explorer. */
async function reviewMessage(m: MoneyCtx, w: WithdrawalRow): Promise<string> {
  return reviewText(netById(m.settings, w.chain_id), w, await playerTotals(m.db, w.account_id, w.id));
}

/** The money context on a withdrawal's network (the main one when that network was taken out). */
function onWithdrawalNetwork(h: Hook, m: MoneyCtx, w: WithdrawalRow): MoneyCtx {
  const s = networkSettings(m.settings, w.chain_id);
  return s ? onNetworkOf(m, s, (n) => h.c.var.deps.chain(n)) : m;
}

/** ✅ / ❌ on a withdrawal message. */
async function onTap(h: Hook, q: TgCallbackQuery): Promise<void> {
  const answer = (text?: string) => h.tg.answerCallbackQuery(q.id!, text).catch((e) => log('answer', e));
  const tap = /^(approve|reject):([0-9a-z]{1,40})$/.exec(q.data ?? '');
  const messageId = q.message?.message_id;
  if (!tap || typeof messageId !== 'number') return void (await answer());
  if (!h.money) return void (await answer(MONEY_OFF));
  const [, action, id] = tap;
  const before = await loadWithdrawal(h.money.db, id);
  const m = before ? onWithdrawalNetwork(h, h.money, before) : h.money;
  let result: string;
  let toast: string;
  let text: string;
  if (!before) {
    [result, toast] = ['找不到這筆提領', '找不到這筆提領'];
    text = esc(q.message?.text ?? '');
  } else {
    // What the message said (the reason is cleared on approval), then the outcome.
    text = await reviewMessage(m, before);
    const gone = action === 'approve' && networkGone(h.money, before);
    const ok = gone ? false : action === 'approve' ? await approveWithdrawal(m, id) : await rejectWithdrawal(m, id, '在 Telegram 拒絕');
    if (gone) {
      [result, toast] = ['這個網路已經停用，不能出款；請按 ❌ 拒絕，錢會退回玩家餘額', '這個網路已經停用'];
    } else if (ok) {
      await audit(h, action === 'approve' ? 'withdrawal_approve' : 'withdrawal_reject', id);
      [result, toast] = action === 'approve' ? [RESULT_APPROVED, '已核准'] : [RESULT_REJECTED, '已拒絕'];
    } else {
      const now = (await loadWithdrawal(m.db, id)) ?? before;
      [result, toast] = [alreadyHandled(now.status), '這筆已經處理過了'];
    }
  }
  await answer(toast);
  await h.tg.editMessageText(h.owner, messageId, withResult(text, result)).catch((e) => {
    if (!notModified(e)) log('edit', e);
  });
}

async function send(h: Hook, text: string, keyboard?: Keyboard): Promise<void> {
  await h.tg.sendMessage(h.owner, text, keyboard);
}

/** /pending: each withdrawal waiting for review, with its buttons. */
async function pending(h: Hook, m: MoneyCtx): Promise<void> {
  const { results } = await m.db
    .prepare(`SELECT * FROM withdrawals WHERE status = 'review' ORDER BY created_at LIMIT ?`)
    .bind(PENDING_LIST + 1)
    .all<WithdrawalRow>();
  if (!results.length) return send(h, NONE_PENDING);
  for (const w of results.slice(0, PENDING_LIST)) {
    await send(h, await reviewMessage(m, w), reviewButtons(w.id));
    // Shown now: the cron doesn't need to send it again.
    await m.db.prepare(`UPDATE withdrawals SET notified_at = ? WHERE id = ? AND status = 'review'`).bind(m.now(), w.id).run();
  }
  if (results.length > PENDING_LIST) {
    const n = await m.db.prepare(`SELECT COUNT(*) AS n FROM withdrawals WHERE status = 'review'`).first<{ n: number }>();
    await send(h, `還有 ${(n?.n ?? 0) - PENDING_LIST} 筆，處理完再傳 /pending。`);
  }
}

async function onMessage(h: Hook, text: string): Promise<void> {
  const command = /^\/([a-z_]+)(?:@\w+)?(?:\s|$)/i.exec(text.trim())?.[1]?.toLowerCase();
  if (command !== 'status' && command !== 'pending') return send(h, HELP_TEXT);
  if (!h.money) return send(h, MONEY_OFF);
  if (command === 'pending') return pending(h, h.money);
  const report = await moneyReport(h.money, h.c.env.HOT_WALLET_ADDRESS, (s) => h.c.var.deps.chain(s));
  return send(h, statusText(netOf(h.money.settings), h.money.now(), report));
}

export async function telegramWebhook(c: C): Promise<Response> {
  const ns = notifySettings(c.env);
  const secret = c.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? '';
  if (!ns || secret.length < 16) fail(404, 'NOT_FOUND', MSG.notFound);
  if (!sameSecret(c.req.header('x-telegram-bot-api-secret-token') ?? '', secret)) fail(403, 'FORBIDDEN', '沒有權限。');
  const body = await c.req.text();
  let update: TgUpdate | null = null;
  try {
    update = body.length <= MAX_UPDATE ? (JSON.parse(body) as TgUpdate) : null;
  } catch {
    update = null;
  }
  const q = update?.callback_query;
  const msg = update?.message;
  const fromOwner = q
    ? typeof q.id === 'string' && isOwner(ns.ownerId, q.from?.id) && isOwner(ns.ownerId, q.message?.chat?.id)
    : !!msg && typeof msg.text === 'string' && isOwner(ns.ownerId, msg.from?.id) && isOwner(ns.ownerId, msg.chat?.id);
  if (fromOwner) {
    const h: Hook = { c, tg: c.var.deps.telegram(ns.token), owner: ns.ownerId, money: moneyCtx(c) };
    try {
      if (q) await onTap(h, q);
      else await onMessage(h, msg!.text!);
    } catch (e) {
      // Answered with 200 anyway: Telegram re-sending the same update wouldn't help.
      log('update', e);
      if (q?.id) await h.tg.answerCallbackQuery(q.id, '暫時沒辦法處理，請再按一次').catch(() => {});
      else await send(h, '暫時查不到，請稍後再試一次。').catch(() => {});
    }
  }
  return c.json({ ok: true });
}
