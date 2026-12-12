// Player-facing API errors (shape: ApiError in shared/api-types.ts). Messages are written in
// Traditional Chinese; the error handler sends them in the player's language (server/i18n.ts).
import type { ErrorCode } from '../shared/api-types';
import { EngineError } from '../shared/engine';
import type { Lang, Vars } from './i18n';
import { fill, t } from './i18n';

export class ApiErr extends Error {
  status: number;
  code: ErrorCode;
  /** Extra top-level fields of the error body (e.g. round, nextClaimAt). */
  extra: Record<string, unknown> | undefined;
  /** The message as written at the throw site, {placeholders} included: the dictionary key. */
  source: string;
  /** Values for the {placeholders} of `source`. */
  vars: Vars | undefined;
  constructor(status: number, code: ErrorCode, message: string, extra?: Record<string, unknown>, vars?: Vars) {
    super(fill(message, vars));
    this.status = status;
    this.code = code;
    this.extra = extra;
    this.source = message;
    this.vars = vars;
  }

  /** The message in the player's language. */
  messageIn(lang: Lang): string {
    return t(lang, this.source, this.vars);
  }
}

/** Throws a player-facing error. Values go in `vars` and the message names them as {placeholders}. */
export function fail(status: number, code: ErrorCode, message: string, extra?: Record<string, unknown>, vars?: Vars): never {
  throw new ApiErr(status, code, message, extra, vars);
}

export const MSG = {
  internal: '系統忙碌，請稍後再試。',
  noSession: '連線已過期，請重新整理頁面。',
  badJson: '資料格式不正確。',
  crossSite: '請直接在 Voxa Bet 網站上操作。',
  moneyOff: '儲值和提領還沒開放。',
  moneyAccount: '請先用錢包或 Google 登入，才能儲值或提領。',
  notFound: '找不到這個項目。',
  gameNotFound: '找不到這款遊戲。',
  playNotFound: '找不到這一局。',
  notReady: '這款遊戲還在準備中。',
  funds: '餘額不足，請調低金額或先儲值。',
  roundActive: '這款遊戲還有一局沒玩完，先把它完成。',
  roundOver: '這一局已經結束了。',
  roundChanged: '這一局有新的進度，畫面已更新。',
  roundsActive: '還有進行中的局，結束後才能更換。',
  paused: '目前暫停開局，請稍後再來。',
  geo: '你所在的地區暫時無法開局或賣回。',
  rateLimited: '操作太頻繁，請稍等幾秒再試。',
  tooManyGuests: '這個網路建立的訪客太多了，請稍後再試。',
  busy: '這一局正在處理中，請再試一次。',
} as const;

/** Map engine errors (bad params/actions, placeholder engines) to API errors; rethrow anything else.
 *  Engine messages are finished Traditional Chinese texts; t() translates them by exact text or,
 *  when they have values in them, by matching the dictionary's {placeholder} templates. */
export function engineFailure(e: unknown): never {
  if (e instanceof EngineError) {
    if (e.code === 'BAD_INPUT') fail(400, 'BAD_INPUT', e.message || MSG.badJson);
    if (e.code === 'NOT_READY') fail(503, 'NOT_READY', MSG.notReady);
    fail(400, 'BAD_INPUT', '這個動作目前不能用。');
  }
  throw e;
}

export function runEngine<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    return engineFailure(e);
  }
}
