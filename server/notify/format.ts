// What the owner reads in Telegram (HTML): Traditional Chinese (Taiwan wording), short, amounts
// like 「120.00 USDT」, addresses shortened and linked to the block explorer, both in the network's
// own form (0x… / "T…" and Tronscan on TRON). Pure functions; every value that comes from the
// database or the chain is escaped.
import type { AdminChain, AdminMoneyResponse } from '../../shared/admin-types';
import type { WithdrawalStatus } from '../../shared/api-types';
import type { MoneyFamily } from '../money/config';
import { explorerTemplates, showAddress } from '../money/config';
import type { WithdrawalRow } from '../money/withdrawals';
import type { Keyboard } from './telegram';

/** Which network a message is about. */
export interface Net {
  chainId: number;
  /** 「BNB Chain」「Polygon」「TRON」. */
  shortName: string;
  /** 'tron': addresses "T…" and Tronscan links (default 'evm'). */
  family?: MoneyFamily;
  explorer: string;
  /** The coin fees are paid in (BNB, POL, ETH, TRX) and its decimals (default 18; TRX 6). */
  nativeSymbol: string;
  nativeDecimals?: number;
  testnet: boolean;
}

export function netOfChain(c: AdminChain): Net {
  return {
    chainId: c.id,
    shortName: c.shortName,
    family: c.family,
    explorer: c.explorer,
    nativeSymbol: c.nativeSymbol,
    nativeDecimals: c.nativeDecimals,
    testnet: c.testnet,
  };
}

const familyOf = (net: Net): MoneyFamily => net.family ?? 'evm';
const nativeDecimals = (net: Net) => net.nativeDecimals ?? 18;
/** Decimal places the fee coin is shown with: 0.0012 BNB, 812.50 TRX. */
const feePlaces = (net: Net) => (nativeDecimals(net) > 6 ? 4 : 2);

/** Base units of the network's own coin → 「0.0012」(BNB) /「812.50」(TRX). */
export function feeUnits(net: Net, raw: bigint): string {
  return units(raw, nativeDecimals(net), feePlaces(net));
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

/** An address (0x hex as stored, or already in the network's form) as people see it on this network:
 *  「T…」 on TRON; anything that isn't an address is left as it is. */
export function netAddress(net: Net, a: string): string {
  try {
    return showAddress({ family: familyOf(net) }, a);
  } catch {
    return a;
  }
}

function links(net: Net): { tx: string; address: string } {
  return explorerTemplates({ family: familyOf(net), explorer: net.explorer });
}

export function addressUrl(net: Net, a: string): string {
  return links(net).address.replace('{address}', netAddress(net, a));
}

export function addressLink(net: Net, a: string): string {
  return `<a href="${esc(addressUrl(net, a))}">${esc(shortAddress(netAddress(net, a)))}</a>`;
}

export function txUrl(net: Net, hash: string): string {
  return links(net).tx.replace('{hash}', hash).replace('{txid}', hash.replace(/^0x/, ''));
}

export function txLink(net: Net, hash: string): string {
  return `<a href="${esc(txUrl(net, hash))}">查看交易</a>`;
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

/** 「網路：Polygon」. */
export function networkLine(net: Net): string {
  return `網路：${esc(net.shortName)}`;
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
    networkLine(net),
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
    networkLine(net),
    `原因：${esc(w.reason ?? '出款沒有成功')}`,
    ...(w.tx_hash ? [txLink(net, w.tx_hash)] : []),
  ].join('\n');
}

export function stuckText(net: Net, w: WithdrawalRow, minutes: number): string {
  return [
    title(net, '提領卡住了，請看一下'),
    `${amount(w.amount_cents, w.token)} → ${addressLink(net, w.to_address)}`,
    networkLine(net),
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
    networkLine(net),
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

/** `home`: the network the player signed in with (the main one); their wallet is linked there. */
export function withdrawAddressText(net: Net, a: NewWithdrawAddress, home: Net = net): string {
  return [
    title(net, '玩家新增了提領地址'),
    `地址 ${addressLink(net, a.address)}${a.label ? `（${esc(a.label)}）` : ''}`,
    networkLine(net),
    `玩家 ${esc(a.display_name)}・${a.kind === 'wallet' && a.account_address ? `錢包 ${addressLink(home, a.account_address)}` : 'Google 帳號'}`,
    `${taipeiTime(a.active_at)} 起可以提領到這個地址。不是玩家本人加的話，請在這之前處理。`,
  ].join('\n');
}

// ---------- hot wallet ----------

export type Shortfall =
  | { kind: 'token'; symbol: string; decimals: number; have: bigint; need: bigint }
  | { kind: 'gas'; have: bigint; stopAt: bigint };

export function shortText(net: Net, hot: string, items: Shortfall[]): string {
  const fee = esc(net.nativeSymbol);
  const lines = items.map((s) =>
    s.kind === 'token'
      ? `・${s.symbol}：錢包有 ${units(s.have, s.decimals)}，等出款的要 ${units(s.need, s.decimals)}（差 ${units(s.need - s.have, s.decimals)} ${s.symbol}）`
      : `・手續費 ${fee} 只剩 ${feeUnits(net, s.have)}（低於 ${feeUnits(net, s.stopAt)} 會停止出款）`,
  );
  return [title(net, '出款錢包不夠付'), networkLine(net), ...lines, `出款錢包 ${addressLink(net, hot)}`, '補足後會自動繼續出款。'].join('\n');
}

/** The sweeper (server/money/sweeps.ts) stopped: not enough of the network's coin for the fee. Base units as decimal strings; need '0' = unknown. */
export interface SweeperGas {
  address: string;
  have: string;
  need: string;
  /** Deposit addresses waiting to be swept. */
  waiting: number;
}

export function sweeperGasText(net: Net, g: SweeperGas): string {
  const need = BigInt(g.need);
  const fee = esc(net.nativeSymbol);
  return [
    title(net, '歸集錢包手續費不足'),
    networkLine(net),
    need > 0n
      ? `・手續費 ${fee} 只剩 ${feeUnits(net, BigInt(g.have))}，下一筆歸集要 ${feeUnits(net, need)}`
      : `・手續費 ${fee} 只剩 ${feeUnits(net, BigInt(g.have))}，不夠付下一筆歸集`,
    `・${count(g.waiting)} 個玩家儲值地址的錢還沒移到出款錢包（玩家餘額不受影響）`,
    `歸集錢包 ${addressLink(net, g.address)}`,
    `補 ${fee} 後會自動繼續歸集。`,
  ].join('\n');
}

/** Balances as returned by moneyReport (formatUnits strings), tokens first, then the network's coin
 *  for fees: 「USDT 1,000.00、BNB 0.1234」「USDT 20.00、TRX 812.50」. */
export function balancesLine(b: Record<string, string>, net: Net): string {
  if (b.error !== undefined) return '餘額暫時查不到';
  const native = net.nativeSymbol;
  const tokens = Object.entries(b).filter(([k]) => k !== native).map(([k, v]) => `${esc(k)} ${decimal(v, 2)}`);
  return [...tokens, ...(b[native] !== undefined ? [`${esc(native)} ${decimal(b[native], feePlaces(net))}`] : [])].join('、');
}

/** One wallet's balances on one network. */
export interface NetBalances {
  net: Net;
  balances: Record<string, string>;
}

/** 「・出款錢包 0x…：USDT 1,000.00、BNB 0.1000」; with several networks the address once, then a line per
 *  network (each linked to that network's explorer; one that writes the address another way, like
 *  TRON's 「T…」, names it in its own form). */
function walletLines(label: string, address: string, list: NetBalances[]): string[] {
  if (list.length === 1) return [`・${label} ${addressLink(list[0].net, address)}：${balancesLine(list[0].balances, list[0].net)}`];
  const first = netAddress(list[0].net, address);
  const same = list.every(({ net }) => netAddress(net, address) === first);
  return [
    `・${label} ${esc(shortAddress(first))}（${same ? '每個網路都是這個地址' : '每個網路都是這個錢包'}）`,
    ...list.map(({ net, balances: b }) => {
      const own = netAddress(net, address);
      const named = own === first ? '' : `（${esc(shortAddress(own))}）`;
      return `　<a href="${esc(addressUrl(net, address))}">${esc(net.shortName)}</a>${named}：${balancesLine(b, net)}`;
    }),
  ];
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
  /** The withdrawal wallet on every network (main first). */
  hot: { address: string; networks: NetBalances[] } | null;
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
    ...(d.hot && d.hot.networks.length ? walletLines('出款錢包', d.hot.address, d.hot.networks) : []),
  ].join('\n');
}

export type MoneyReport = AdminMoneyResponse;

const cents = (usdt: number) => Math.round(usdt * 100);

/** /status: the numbers of GET /api/admin/money, short; the wallets on every network (a heading per
 *  network when there are several). */
export function statusText(net: Net, now: number, r: MoneyReport): string {
  const review = r.waiting.filter((w) => w.status === 'review').length;
  const several = r.networks.length > 1;
  const wallets = r.networks.flatMap(({ chain, wallets: { hot, deposit: dep } }) => {
    const n = netOfChain(chain);
    return [
      ...(several ? [`<b>${esc(n.shortName)}</b>`] : []),
      ...(hot ? [`・出款錢包 ${addressLink(n, hot.address)}：${balancesLine(hot.balances, n)}`] : []),
      ...(!hot || hot.address.toLowerCase() !== dep.address.toLowerCase()
        ? [`・儲值地址 ${addressLink(n, dep.address)}：${balancesLine(dep.balances, n)}`]
        : []),
    ];
  });
  return [
    title(net, '現況'),
    `・玩家儲值合計 ${amount(cents(r.totals.deposited))}`,
    `・已出款合計 ${amount(cents(r.totals.withdrawn))}`,
    `・待出款 ${amount(cents(r.totals.owed))}（等你核准 ${review}、排隊 ${r.waiting.length - review}、出款中 ${r.inflight.length}）`,
    `・玩家餘額合計 ${amount(cents(r.totals.walletBalances))}`,
    ...(r.unmatchedDeposits.length ? [`・不明來源的儲值 ${r.unmatchedDeposits.length} 筆`] : []),
    ...wallets,
    `（${taipeiTime(now)}）`,
  ].join('\n');
}

export const HELP_TEXT = ['可以用的指令：', '/status 現況（金額、錢包餘額）', '/pending 等你核准的提領'].join('\n');
export const NONE_PENDING = '目前沒有等你核准的提領。';
export const MONEY_OFF = '儲值和提領目前是關閉的。';
