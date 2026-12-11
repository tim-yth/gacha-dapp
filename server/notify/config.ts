// Telegram settings for owner notifications and the approval webhook, read from the environment.
// Turned on with NOTIFY=on; the bot token (TELEGRAM_BOT_TOKEN) and the webhook secret
// (TELEGRAM_WEBHOOK_SECRET, website only) are secrets.
import type { Env } from '../env';

export interface NotifySettings {
  token: string;
  /** Chat id of the owner's private chat with the bot (= the owner's user id). */
  ownerId: string;
  daily: boolean;
}

/** Settings, or null when notifications are off or the token / owner id is missing. */
export function notifySettings(env: Env): NotifySettings | null {
  if ((env.NOTIFY ?? '').trim().toLowerCase() !== 'on') return null;
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const ownerId = env.TELEGRAM_OWNER_ID?.trim() ?? '';
  if (!/^\d+:[\w-]{20,}$/.test(token) || !/^\d{1,20}$/.test(ownerId)) {
    console.error('[notify] settings: TELEGRAM_BOT_TOKEN or TELEGRAM_OWNER_ID missing or invalid');
    return null;
  }
  return { token, ownerId, daily: (env.NOTIFY_DAILY ?? '').trim().toLowerCase() !== 'off' };
}
