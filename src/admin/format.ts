// Numbers and times for the dashboard (Traditional Chinese, Asia/Taipei).
import type { AdminChain } from '../../shared/admin-types';
import { GAME_BY_ID, isGameId } from '../../shared/catalog';

const TZ = 'Asia/Taipei';

const money2 = new Intl.NumberFormat('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 });

/** 1,234.50 */
export function fmtU(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return money2.format(v);
}

/** +12.30 / −4.00 (for results that can go either way). */
export function fmtSigned(v: number): string {
  if (v === 0) return '0.00';
  return `${v > 0 ? '+' : '−'}${money2.format(Math.abs(v))}`;
}

/** 12.9 萬 / 1,284 — short money for tiles and axes. */
export function fmtCompact(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 100_000_000) return `${sign}${trim(a / 100_000_000)} 億`;
  if (a >= 10_000) return `${sign}${trim(a / 10_000)} 萬`;
  if (a >= 1_000) return `${sign}${int.format(Math.round(a))}`;
  if (a >= 100) return `${sign}${Math.round(a)}`;
  return `${sign}${trim(a)}`;
}

function trim(x: number): string {
  return x >= 100 ? String(Math.round(x)) : x.toFixed(x >= 10 ? 1 : 2).replace(/\.?0+$/, '');
}

export function fmtInt(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : int.format(v);
}

/** 99.04% */
export function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

export function fmtMult(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return `${v >= 100 ? int.format(Math.round(v)) : v.toFixed(2)}x`;
}

const timeFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const dateTimeFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const dateFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, month: 'numeric', day: 'numeric' });
const hourFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, hour: '2-digit', hour12: false });

/** 14:03:22 */
export const fmtClock = (t: number) => timeFmt.format(t);
/** 12/12 14:03 */
export const fmtDateTime = (t: number | null | undefined) => (t ? dateTimeFmt.format(t) : '—');
/** 2026/12/12 */
export const fmtDate = (t: number | null | undefined) => (t ? dateFmt.format(t) : '—');
/** 12/12 */
export const fmtDay = (t: number) => dayFmt.format(t);
/** 14 時 */
export const fmtHour = (t: number) => `${hourFmt.format(t).replace(/\D/g, '').padStart(2, '0')}:00`;

/** 剛剛 / 5 分鐘前 / 3 小時前 / 2 天前 / 12/1 */
export function fmtAgo(t: number | null | undefined, now = Date.now()): string {
  if (!t) return '—';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return '剛剛';
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`;
  if (s < 86_400) return `${Math.floor(s / 3600)} 小時前`;
  if (s < 30 * 86_400) return `${Math.floor(s / 86_400)} 天前`;
  return fmtDate(t);
}

/** Time left until `t`: 3 小時 / 5 天 / 永久. */
export function fmtUntil(t: number, now = Date.now()): string {
  if (t >= 253_402_300_000_000) return '永久';
  const h = Math.max(0, (t - now) / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} 分鐘`;
  if (h < 48) return `${Math.round(h)} 小時`;
  return `${Math.round(h / 24)} 天`;
}

export function gameName(id: string): string {
  return isGameId(id) ? GAME_BY_ID[id].name : id;
}

export function shortAddr(a: string | null | undefined): string {
  if (!a) return '—';
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

/** A transaction on its network's explorer, from the network's link template (Tronscan wants the id without 0x). */
export function txUrl(chain: Pick<AdminChain, 'explorerTx'> | null | undefined, hash: string | null | undefined): string | null {
  if (!chain || !hash) return null;
  return chain.explorerTx.replace('{hash}', hash).replace('{txid}', hash.replace(/^0x/, ''));
}

/** An address (as the server gives it: 0x… or "T…") on its network's explorer. */
export function addrUrl(chain: Pick<AdminChain, 'explorerAddress'> | null | undefined, addr: string | null | undefined): string | null {
  if (!chain || !addr) return null;
  return chain.explorerAddress.replace('{address}', addr);
}

export const WITHDRAWAL_STATUS: Record<string, string> = {
  review: '等你核准',
  queued: '排隊出款',
  signed: '準備送出',
  sent: '已送出，等確認',
  done: '已到帳',
  failed: '沒有成功',
  rejected: '已拒絕',
  cancelled: '玩家取消',
};

export const LEDGER_KIND: Record<string, string> = {
  grant: '開戶贈送',
  faucet: '領測試額度',
  bet: '下注',
  buyback: '卡片賣回',
  adjust: '人工調整',
  deposit: '儲值',
  withdraw: '提領',
  withdraw_refund: '提領退回',
};

export const ANCHOR_STATUS: Record<string, string> = {
  signed: '準備送出',
  sent: '已送出，等確認',
  done: '已上鏈',
  failed: '沒有成功',
};
