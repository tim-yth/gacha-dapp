// 金額 / 倍率顯示：全站一律小數 2 位（避免 135.90000000000003 這類浮點誤差直接上畫面）。
// Dates and numbers follow the chosen language (zh-TW / zh-CN / en-US).
import { getLocale, t } from './i18n';
import type { Locale } from './i18n';
import { payoutCents } from '../../shared/engine';

const INTL_TAG: Record<Locale, string> = { 'zh-Hant': 'zh-TW', 'zh-Hans': 'zh-CN', en: 'en-US' };

/** BCP 47 tag of the current language, for Intl / toLocaleString. */
export function intlLocale(): string {
  return INTL_TAG[getLocale()];
}

const moneyFormats = new Map<string, Intl.NumberFormat>();
const money = {
  format(n: number): string {
    const tag = intlLocale();
    let f = moneyFormats.get(tag);
    if (!f) moneyFormats.set(tag, (f = new Intl.NumberFormat(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
    return f.format(n);
  },
};

/** 金額取到分：所有加減乘之後的結果先過這裡再存 / 比較 */
export function cents(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** 這局贏了能拿回的金額：金額 × 倍率，取到分、無條件捨去（和伺服器結算一樣） */
export function payoutOf(amount: number, mult: number): number {
  return payoutCents(Math.round(amount * 100), mult) / 100;
}

/** 135.9 → "135.90"、12345.6 → "12,345.60" */
export function fmtMoney(n: number): string {
  return money.format(cents(n));
}

/** 帶正負號：+12.30 / −4.50（負號用全形減號，與數字等寬對齊） */
export function fmtSigned(n: number): string {
  const v = cents(n);
  if (v > 0) return '+' + money.format(v);
  if (v < 0) return '−' + money.format(-v);
  return money.format(0);
}

/** 倍率：1.3 → "1.30x" */
export function fmtMult(m: number): string {
  return money.format(Math.round(m * 100) / 100) + 'x';
}

/** 百分比：50 → "50%"，12.5 → "12.5%" */
export function fmtPct(p: number): string {
  return (Math.round(p * 10) / 10).toString() + '%';
}

/** '12/2 14:05' (English: 'Dec 2, 14:05') */
/** Date and time with the year, for far-off moments (when a self-exclusion ends). */
export function fmtDateTime(ms: number): string {
  const d = new Date(ms);
  if (getLocale() === 'en') {
    return d.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fmtTime(ms: number): string {
  const d = new Date(ms);
  if (getLocale() === 'en') {
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function shortHash(h: string, head = 6, tail = 4): string {
  return h.length > head + tail + 1 ? h.slice(0, head) + '…' + h.slice(-tail) : h;
}

/** Remaining time for countdown chips: '2 天 4 小時' / '5 小時 12 分' / '42:08' / '0:09'. */
export function fmtCountdown(ms: number): string {
  if (ms <= 0) return t('已到期');
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return t('{d} 天 {h} 小時', { d, h });
  if (h > 0) return t('{h} 小時 {m} 分', { h, m });
  return `${m}:${String(sec).padStart(2, '0')}`;
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

/** '12月2日 星期三' (English: 'Wednesday, December 2') */
export function fmtLongDate(ms: number): string {
  const d = new Date(ms);
  if (getLocale() === 'en') return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return `${d.getMonth() + 1}月${d.getDate()}日 星期${WEEK[d.getDay()]}`;
}

/** Section title for a day: 今天 / 昨天 / 12月2日 星期三. */
export function fmtDay(ms: number, now = Date.now()): string {
  const a = new Date(ms);
  const b = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(b) - day(a)) / 86400000);
  if (diff === 0) return t('今天');
  if (diff === 1) return t('昨天');
  if (a.getFullYear() !== b.getFullYear()) {
    if (getLocale() === 'en') return a.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    return `${a.getFullYear()}年${a.getMonth() + 1}月${a.getDate()}日`;
  }
  return fmtLongDate(ms);
}

/** '14:05' */
export function fmtClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Day key for grouping (local date). */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
