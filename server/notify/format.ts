// What the owner reads in Telegram (HTML): Traditional Chinese (Taiwan wording), short, amounts
// like 「120.00 USDT」, addresses shortened and linked to the block explorer. Pure functions;
// every value that comes from the database or the chain is escaped.
import type { WithdrawalStatus } from '../../shared/api-types';
import type { moneyReport } from '../money/report';
import type { WithdrawalRow } from '../money/withdrawals';
import type { Keyboard } from './telegram';

/** Which network the messages are about. */
export interface Net {
  explorer: string;
  testnet: boolean;
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function group(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 12000 → 「120.00 USDT」. signed: gains get a +. */
export function amount(cents: number, symbol = 'USDT', signed = false): string {
  const c = Math.round(cents);
  const abs = Math.abs(c);
  const sign = c < 0 ? '-' : signed && c > 0 ? '+' : '';
  return `${sign}${group(String(Math.floor(abs / 100)))}.${String(abs % 100).padStart(2, '0')} ${symbol}`;
}

/** A decimal string (as from formatUnits) cut, not rounded, to `places` decimals, with thousands commas. */
export function decimal(value: string, places: number): string {
  const neg = value.startsWith('-');
  const [whole, frac = ''] = (neg ? value.slice(1) : value).split('.');
  return `${neg ? '-' : ''}${group(whole || '0')}${places > 0 ? `.${frac.padEnd(places, '0').slice(0, places)}` : ''}`;
}

/** Token base units → 「1,234.56」 (cut to `places`). */
export function units(raw: bigint, decimals: number, places = 2): string {
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const s = abs.toString().padStart(decimals + 1, '0');
  return decimal(`${neg ? '-' : ''}${s.slice(0, s.length - decimals)}.${s.slice(s.length - decimals)}`, places);
}

export function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export function addressLink(net: Net, a: string): string {
  return `<a href="${esc(`${net.explorer}/address/${a}`)}">${esc(shortAddress(a))}</a>`;
}

export function txLink(net: Net, hash: string): string {
  return `<a href="${esc(`${net.explorer}/tx/${hash}`)}">查看交易</a>`;
}

const TAIPEI_MS = 8 * 3_600_000; // Asia/Taipei has no daylight saving time

/** 「12/11 21:05」 in Taiwan time. */
export function taipeiTime(ms: number): string {
  const d = new Date(ms + TAIPEI_MS).toISOString();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${d.slice(11, 16)}`;
}

/** 「2026-12-11」 in Taiwan time. */
export function taipeiDate(ms: number): string {
  return new Date(ms + TAIPEI_MS).toISOString().slice(0, 10);
}

export function taipeiHour(ms: number): number {
  return new Date(ms + TAIPEI_MS).getUTCHours();
}

function title(net: Net, text: string): string {
  return `<b>${text}</b>${net.testnet ? '（測試網）' : ''}`;
}

const count = (n: number) => group(String(n));

// ---------- withdrawals ----------

/** A player's history, in cents (shown next to a withdrawal waiting for review). */
export interface PlayerTotals {
  deposited: number;
  /** Paid out (done). */
  withdrawn: number;
  /** Other withdrawals not paid yet (and how many). */
  pending: number;
  pendingCount: number;
  /** Buybacks minus bets. */
  playNet: number;
  rounds: number;
  /** Starting grant, test credits and manual adjustments. */
  gifts: number;
  balance: number;
  /** 1 when the withdrawal goes to the player's own (signed-in) wallet, 0 for a saved withdrawal address. */
  ownWallet?: number;
}

export function reviewText(net: Net, w: WithdrawalRow, p: PlayerTotals): string {
  return [
    title(net, '提領等你核准'),
    `<b>${amount(w.amount_cents, w.token)}</b>`,
    p.ownWallet === 0 ? `提領到 ${addressLink(net, w.to_address)}（玩家自己新增的地址）` : `玩家錢包 ${addressLink(net, w.to_address)}`,
    `原因：${esc(w.reason ?? '需要人工確認')}`,
    `申請時間 ${taipeiTime(w.created_at)}`,
    '',
    '<b>這位玩家</b>',
    `・儲值 ${amount(p.deposited)}`,
    `・已提領 ${amount(p.withdrawn)}`,
    ...(p.pendingCount ? [`・其他待出款 ${amount(p.pending)}（${count(p.pendingCount)} 筆）`] : []),
    `・遊戲輸贏 ${amount(p.playNet, 'USDT', true)}（${count(p.rounds)} 局）`,
    ...(p.gifts ? [`・贈送／調整 ${amount(p.gifts)}`] : []),
    `・目前餘額 ${amount(p.balance)}`,
  ].join('\n');
}

export function reviewButtons(id: string): Keyboard {
  return [
    [
      { text: '✅ 核准', callback_data: `approve:${id}` },
      { text: '❌ 拒絕', callback_data: `reject:${id}` },
    ],
  ];
}

export const RESULT_APPROVED = '已核准，下一分鐘出款';
export const RESULT_REJECTED = '已拒絕，已退回玩家餘額';

export const STATUS_TEXT: Record<WithdrawalStatus, string> = {
  review: '還在等你核准',
  queued: '已核准，等待出款',
  signed: '出款中',
  sent: '出款中',
  done: '已出款',
  failed: '出款失敗，已退回玩家餘額',
  rejected: '已拒絕，已退回玩家餘額',
  cancelled: '玩家已取消，已退回餘額',
};

export function alreadyHandled(status: WithdrawalStatus): string {
  return `這筆已經處理過了（${STATUS_TEXT[status]}）`;
}

/** The message after a tap: what it said, plus the result in bold. */
export function withResult(text: string, result: string): string {
  return `${text}\n\n<b>${esc(result)}</b>`;
}

export function failedText(net: Net, w: WithdrawalRow): string {
  return [
    title(net, '提領失敗，已退回玩家餘額'),
    `${amount(w.amount_cents, w.token)} → ${addressLink(net, w.to_address)}`,
    `原因：${esc(w.reason ?? '出款沒有成功')}`,
    ...(w.tx_hash ? [txLink(net, w.tx_hash)] : []),
  ].join('\n');
}

export function stuckText(net: Net, w: WithdrawalRow, minutes: number): string {
  return [
    title(net, '提領卡住了，請看一下'),
    `${amount(w.amount_cents, w.token)} → ${addressLink(net, w.to_address)}`,
    `出款 ${count(minutes)} 分鐘了還沒完成`,
    ...(w.reason ? [`狀況：${esc(w.reason)}`] : []),
    ...(w.tx_hash ? [txLink(net, w.tx_hash)] : []),
  ].join('\n');
}

// ---------- deposits ----------

export interface UnmatchedDeposit {
  account_id: string | null;
  token: string;
  from_address: string;
  tx_hash: string;
  amount_cents: number;
}

export function unmatchedText(net: Net, d: UnmatchedDeposit): string {
  return [
    title(net, '收到不明來源的儲值'),
    `${amount(d.amount_cents, d.token)}，從 ${addressLink(net, d.from_address)}`,
    d.account_id ? '這是玩家帳號的儲值，但帳號不在可以儲值的名單（或金額低於最低儲值），所以沒有入帳。' : '這個地址不是任何玩家的錢包，所以沒有入帳。',
    '需要人工處理（退回或補登）。',
    txLink(net, d.tx_hash),
  ].join('\n');
}

// ---------- withdrawal addresses ----------

export interface NewWithdrawAddress {
  address: string;
  label: string | null;
  active_at: number;
  display_name: string;
  kind: string;
  /** The player's wallet (wallet accounts). */
  account_address: string | null;
}

export function withdrawAddressText(net: Net, a: NewWithdrawAddress): string {
  return [
    title(net, '玩家新增了提領地址'),
    `地址 ${addressLink(net, a.address)}${a.label ? `（${esc(a.label)}）` : ''}`,
    `玩家 ${esc(a.display_name)}・${a.kind === 'wallet' && a.account_address ? `錢包 ${addressLink(net, a.account_address)}` : 'Google 帳號'}`,
    `${taipeiTime(a.active_at)} 起可以提領到這個地址。不是玩家本人加的話，請在這之前處理。`,
  ].join('\n');
}

// ---------- hot wallet ----------

export type Shortfall =
  | { kind: 'token'; symbol: string; decimals: number; have: bigint; need: bigint }
  | { kind: 'gas'; have: bigint; stopAt: bigint };

export function shortText(net: Net, hot: string, items: Shortfall[]): string {
  const lines = items.map((s) =>
    s.kind === 'token'
      ? `・${s.symbol}：錢包有 ${units(s.have, s.decimals)}，等出款的要 ${units(s.need, s.decimals)}（差 ${units(s.need - s.have, s.decimals)} ${s.symbol}）`
      : `・手續費 BNB 只剩 ${units(s.have, 18, 4)}（低於 ${units(s.stopAt, 18, 4)} 會停止出款）`,
  );
  return [title(net, '出款錢包不夠付'), ...lines, `出款錢包 ${addressLink(net, hot)}`, '補足後會自動繼續出款。'].join('\n');
}

/** The sweeper (server/money/sweeps.ts) stopped: not enough BNB for the fee. Wei as decimal strings; need '0' = unknown. */
export interface SweeperGas {
  address: string;
  have: string;
  need: string;
  /** Deposit addresses waiting to be swept. */
  waiting: number;
}

export function sweeperGasText(net: Net, g: SweeperGas): string {
  const need = BigInt(g.need);
  return [
    title(net, '歸集錢包手續費不足'),
    need > 0n
      ? `・手續費 BNB 只剩 ${units(BigInt(g.have), 18, 4)}，下一筆歸集要 ${units(need, 18, 4)}`
      : `・手續費 BNB 只剩 ${units(BigInt(g.have), 18, 4)}，不夠付下一筆歸集`,
    `・${count(g.waiting)} 個玩家儲值地址的錢還沒移到出款錢包（玩家餘額不受影響）`,
    `歸集錢包 ${addressLink(net, g.address)}`,
    '補 BNB 後會自動繼續歸集。',
  ].join('\n');
}

/** Balances as returned by moneyReport (formatUnits strings, BNB first): 「USDT 1,000.00、BNB 0.1234」. */
export function balancesLine(b: Record<string, string>): string {
  if (b.error !== undefined) return '餘額暫時查不到';
  const tokens = Object.entries(b).filter(([k]) => k !== 'BNB').map(([k, v]) => `${esc(k)} ${decimal(v, 2)}`);
  return [...tokens, ...(b.BNB !== undefined ? [`BNB ${decimal(b.BNB, 4)}`] : [])].join('、');
}

// ---------- reports ----------

export interface DailyNumbers {
  /** Credited deposits, paid withdrawals and failed ones in the last 24 h. */
  deposits: number;
  depositCents: number;
  paid: number;
  paidCents: number;
  failed: number;
  unmatched: number;
  /** Not paid yet (review + queued + being paid), and how many wait for review. */
  owedCents: number;
  review: number;
  /** What wallet and Google accounts hold now. */
  playerCents: number;
  hot: { address: string; balances: Record<string, string> } | null;
}

export function dailyText(net: Net, now: number, d: DailyNumbers): string {
  return [
    title(net, `每日摘要 ${taipeiTime(now).split(' ')[0]}`),
    '<b>過去 24 小時</b>',
    `・儲值 ${count(d.deposits)} 筆，${amount(d.depositCents)}`,
    `・出款 ${count(d.paid)} 筆，${amount(d.paidCents)}`,
    ...(d.failed ? [`・出款失敗退回 ${count(d.failed)} 筆`] : []),
    ...(d.unmatched ? [`・不明來源的儲值 ${count(d.unmatched)} 筆`] : []),
    '<b>現在</b>',
    `・待出款 ${amount(d.owedCents)}${d.review ? `（等你核准 ${count(d.review)} 筆）` : ''}`,
    `・玩家餘額合計 ${amount(d.playerCents)}`,
    ...(d.hot ? [`・出款錢包 ${addressLink(net, d.hot.address)}：${balancesLine(d.hot.balances)}`] : []),
  ].join('\n');
}

export type MoneyReport = Awaited<ReturnType<typeof moneyReport>>;

const cents = (usdt: number) => Math.round(usdt * 100);

/** /status: the numbers of GET /api/admin/money, short. */
export function statusText(net: Net, now: number, r: MoneyReport): string {
  const review = r.waiting.filter((w) => w.status === 'review').length;
  const hot = r.wallets.hot;
  const dep = r.wallets.deposit;
  return [
    title(net, '現況'),
    `・玩家儲值合計 ${amount(cents(r.totals.deposited))}`,
    `・已出款合計 ${amount(cents(r.totals.withdrawn))}`,
    `・待出款 ${amount(cents(r.totals.owed))}（等你核准 ${review}、排隊 ${r.waiting.length - review}、出款中 ${r.inflight.length}）`,
    `・玩家餘額合計 ${amount(cents(r.totals.walletBalances))}`,
    ...(hot ? [`・出款錢包 ${addressLink(net, hot.address)}：${balancesLine(hot.balances)}`] : []),
    ...(!hot || hot.address.toLowerCase() !== dep.address.toLowerCase() ? [`・儲值地址 ${addressLink(net, dep.address)}：${balancesLine(dep.balances)}`] : []),
    ...(r.unmatchedDeposits.length ? [`・不明來源的儲值 ${r.unmatchedDeposits.length} 筆`] : []),
    `（${taipeiTime(now)}）`,
  ].join('\n');
}

export const HELP_TEXT = ['可以用的指令：', '/status 現況（金額、錢包餘額）', '/pending 等你核准的提領'].join('\n');
export const NONE_PENDING = '目前沒有等你核准的提領。';
export const MONEY_OFF = '儲值和提領目前是關閉的。';
