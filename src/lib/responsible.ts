// Responsible play on the client: the 18+ question before the first round, clear explanations when
// a break or a limit stops a round, and the play-time reminder. The server enforces all of it
// (server/limits.ts); this only asks and explains.
import { useEffect } from 'react';
import type { AccountDTO, ApiError, PlayPauseDTO } from '../../shared/api-types';
import { ApiFailure } from '../api/client';
import { accountStore, refresh as refreshAccount, useAccount } from '../api/account';
import { confirmAdult } from '../api/endpoints';
import { push } from '../app/nav';
import { showAlert } from '../ui/feedback';
import { fmtDateTime, fmtMoney, fmtSigned } from './format';
import { haptic } from './haptics';
import { t } from './i18n';

export const LIMITS_PATH = '/account/limits';

let asking: Promise<boolean> | null = null;

/** Ask once per account: "18 or older?" Resolves true when confirmed (now or before). */
export function ensureAdult(): Promise<boolean> {
  if (accountStore.getSnapshot().account?.play?.adult !== false) return Promise.resolve(true);
  asking ??= (async () => {
    try {
      const ok = await showAlert({
        title: t('你已年滿 18 歲嗎？'),
        message: t('Voxa Bet 只開放給 18 歲以上的玩家，確認後就可以開始玩。'),
        actions: [
          { label: t('還沒'), value: false, tone: 'cancel' },
          { label: t('我已年滿 18 歲'), value: true, tone: 'primary' },
        ],
      });
      if (!ok) return false;
      await confirmAdult();
      await refreshAccount();
      return true;
    } catch (e) {
      if (e instanceof ApiFailure) void showAlert({ title: e.message, actions: [{ label: t('好'), value: true, tone: 'primary' }] });
      return false;
    } finally {
      asking = null;
    }
  })();
  return asking;
}

/** What a break or self-exclusion means, for alerts and the limits page. */
export function pauseText(p: PlayPauseDTO): { title: string; message: string } {
  const after = t('收藏的卡片仍然可以賣回，餘額也可以提領。');
  if (p.kind === 'break') return { title: t('暫停中'), message: `${t('你設定的暫停會在 {date} 結束，這段時間不能開新局。', { date: fmtDateTime(p.until) })}${after}` };
  if (p.forever) return { title: t('自我排除中'), message: `${t('你已選擇永久自我排除，不能再開新局。')}${after}` };
  return { title: t('自我排除中'), message: `${t('你已選擇自我排除到 {date}，這段時間不能開新局。', { date: fmtDateTime(p.until) })}${after}` };
}

/** A round refused by the player's own break or limit: explain it in an alert with a way to the settings. True if handled. */
export function explainPlayBlock(e: unknown): boolean {
  if (!(e instanceof ApiFailure) || (e.code !== 'SELF_PAUSED' && e.code !== 'PLAY_LIMIT')) return false;
  const body = e.body as ApiError | null;
  const text = e.code === 'SELF_PAUSED' && body?.pause ? pauseText(body.pause) : { title: t('已達到你設定的上限'), message: e.message };
  haptic('warning');
  void showAlert({
    title: text.title,
    message: text.message,
    actions: [
      { label: t('查看設定'), value: 'settings', tone: 'cancel' },
      { label: t('好'), value: 'ok', tone: 'primary' },
    ],
  }).then((v) => {
    if (v === 'settings') push(LIMITS_PATH);
  });
  return true;
}

// ---------- play-time reminder ----------

interface ReminderClock {
  accountId: string;
  /** When the first round of this visit started (null until then). */
  start: number | null;
  /** Reminders shown so far. */
  shown: number;
  /** Stats when the visit began: staked, and sold back + still sellable. */
  staked: number;
  back: number;
  plays: number;
}

const KEY = 'sb_play_clock';

function readClock(): ReminderClock | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as ReminderClock | null;
  } catch {
    return null;
  }
}

function writeClock(c: ReminderClock): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode: the reminder still works for this page */
  }
  memory = c;
}

let memory: ReminderClock | null = null;

function baseline(a: AccountDTO): ReminderClock {
  return { accountId: a.id, start: null, shown: 0, staked: a.stats.wagered, back: a.stats.returned + a.stats.pending, plays: a.stats.plays };
}

/** Every `reminderMinutes` of play in this visit: how long, how much staked, the net result. Mount once (app shell). */
export function usePlayReminder(): void {
  const { account } = useAccount();
  const minutes = account?.play?.reminderMinutes ?? 0;

  // Start the clock at the first round of the visit (a new account starts a new clock).
  useEffect(() => {
    if (!account) return;
    let c = memory ?? readClock();
    if (!c || c.accountId !== account.id) c = baseline(account);
    if (c.start === null && account.stats.plays > c.plays) c = { ...c, start: Date.now() };
    writeClock(c);
  }, [account]);

  useEffect(() => {
    if (minutes <= 0) return;
    let open = false;
    const tick = () => {
      const c = memory;
      const a = accountStore.getSnapshot().account;
      if (open || !c || c.start === null || !a || a.id !== c.accountId) return;
      const due = c.start + (c.shown + 1) * minutes * 60_000;
      if (Date.now() < due || document.visibilityState !== 'visible') return;
      const played = Math.round((Date.now() - c.start) / 60_000);
      const staked = a.stats.wagered - c.staked;
      const net = a.stats.returned + a.stats.pending - c.back - staked;
      // Skip ahead if the page slept through several reminders.
      writeClock({ ...c, shown: Math.floor((Date.now() - c.start) / (minutes * 60_000)) });
      open = true;
      haptic('warning');
      void showAlert({
        title: t('休息一下吧'),
        message: t('你已經玩了 {minutes} 分鐘，這段時間下注 {staked} USDT，淨盈虧 {net} USDT。', {
          minutes: played,
          staked: fmtMoney(staked),
          net: fmtSigned(net),
        }),
        actions: [
          { label: t('設定限制'), value: 'settings', tone: 'cancel' },
          { label: t('繼續玩'), value: 'ok', tone: 'primary' },
        ],
      }).then((v) => {
        open = false;
        if (v === 'settings') push(LIMITS_PATH);
      });
    };
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, [minutes]);
}
