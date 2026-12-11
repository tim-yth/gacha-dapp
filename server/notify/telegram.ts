// Tiny Telegram Bot API client: sendMessage (with inline buttons), editMessageText and
// answerCallbackQuery, over fetch. Messages use HTML formatting with link previews off.
// The bot token is part of every request URL, so it never goes into an error or a log.
export interface InlineButton {
  text: string;
  /** At most 64 bytes; comes back in the callback query when the button is tapped. */
  callback_data: string;
}

export type Keyboard = InlineButton[][];

export interface TelegramClient {
  /** Send an HTML message; returns its message_id. */
  sendMessage(chatId: string, text: string, keyboard?: Keyboard): Promise<number>;
  /** Replace a message's text. Its buttons are removed unless `keyboard` is given. */
  editMessageText(chatId: string, messageId: number, text: string, keyboard?: Keyboard): Promise<void>;
  /** Stop the spinner on a tapped button, optionally with a short notice. */
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
}

export class TelegramError extends Error {
  /** Telegram's error_code (0: no answer — network error or timeout). */
  readonly code: number;
  /** Seconds Telegram asks to wait (429 Too Many Requests). */
  readonly retryAfter: number | null;
  constructor(method: string, code: number, description: string, retryAfter: number | null = null) {
    super(`telegram ${method}: ${code} ${description}`.slice(0, 300));
    this.name = 'TelegramError';
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/** Editing a message to the text it already has. */
export function notModified(e: unknown): boolean {
  return e instanceof TelegramError && e.code === 400 && e.message.includes('message is not modified');
}

/** Telegram refuses texts over 4,096 characters. Whole lines are dropped so HTML tags stay closed. */
const MAX_TEXT = 4_000;

function clip(text: string): string {
  if (text.length <= MAX_TEXT) return text;
  const lines = text.split('\n');
  while (lines.length > 1 && lines.join('\n').length > MAX_TEXT - 2) lines.pop();
  return `${lines.join('\n')}\n…`;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

interface ApiAnswer<T> {
  ok?: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

export function telegramClient(token: string, fetchFn: FetchLike = (url, init) => fetch(url, init), timeoutMs = 10_000): TelegramClient {
  const base = `https://api.telegram.org/bot${token.trim()}/`;

  async function call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    let res: Response;
    try {
      res = await fetchFn(base + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      // Not the original error: network errors can quote the URL, which holds the token.
      throw new TelegramError(method, 0, e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'network error');
    }
    let data: ApiAnswer<T>;
    try {
      data = (await res.json()) as ApiAnswer<T>;
    } catch {
      throw new TelegramError(method, res.status, 'unreadable answer');
    }
    if (!data.ok) throw new TelegramError(method, data.error_code ?? res.status, String(data.description ?? 'error'), data.parameters?.retry_after ?? null);
    return data.result as T;
  }

  const common = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } };
  return {
    async sendMessage(chatId, text, keyboard) {
      const r = await call<{ message_id: number }>('sendMessage', {
        chat_id: chatId,
        text: clip(text),
        ...common,
        ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
      });
      return r.message_id;
    },
    async editMessageText(chatId, messageId, text, keyboard) {
      await call('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: clip(text),
        ...common,
        reply_markup: { inline_keyboard: keyboard ?? [] },
      });
    },
    async answerCallbackQuery(callbackQueryId, text) {
      await call('answerCallbackQuery', { callback_query_id: callbackQueryId, ...(text ? { text } : {}) });
    },
  };
}
