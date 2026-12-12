// 儲值／提領 shared pieces: the money data of the signed-in account (wallet or Google; GET /api/wallet/money),
// the deposit flow (wallet → sent → confirmed) that keeps tracking after the sheet closes,
// status wording, explorer links and the "sign in first" panel.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { MoneyConfigDTO, MoneyResponse, MoneyTokenDTO, WithdrawalDTO, WithdrawalStatus } from '../../shared/api-types';
import { accountStore, useAccount } from '../api/account';
import { ApiFailure } from '../api/client';
import { getMoney, reportDeposit } from '../api/endpoints';
import { ActivityIndicator, Button } from '../ui/Button';
import { Badge } from '../ui/display';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { showAlert, showBanner } from '../ui/feedback';
import { bumpData, useResource } from '../lib/data';
import { fmtMoney, intlLocale } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { GoogleButton } from './GoogleButton';
import { ensureChain, findProviderFor, isUserRejection, sendTokenTransfer, WalletIssue } from './wallets';
import './money.css';
import { t } from '../lib/i18n';

/** Official page that gives out test BNB (the network fee on the test network). */
export const TEST_BNB_URL = 'https://www.bnbchain.org/en/testnet-faucet';

export function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export function explorerTxUrl(explorer: string, hash: string): string {
  return `${explorer.replace(/\/+$/, '')}/tx/${hash}`;
}

export function openExternal(url: string): void {
  window.open(url, '_blank', 'noopener');
}

export async function copyText(text: string, title = t('地址已複製')): Promise<void> {
  await navigator.clipboard?.writeText(text).catch(() => {});
  haptic('light');
  showBanner({ title, subtitle: shortAddress(text), icon: 'copy' });
}

/** 「USDT」 or 「USDT、USDC」 */
export function tokenNames(money: MoneyConfigDTO): string {
  return money.tokens.map((t) => t.symbol).join(t('、'));
}

/** The chosen token (falls back to the first one when the list changed). */
export function useTokenChoice(money: MoneyConfigDTO | null): [MoneyTokenDTO | null, (symbol: string) => void] {
  const [symbol, setSymbol] = useState<string | null>(null);
  const token = money ? (money.tokens.find((t) => t.symbol === symbol) ?? money.tokens[0] ?? null) : null;
  return [token, setSymbol];
}

// ---------- withdrawal wording ----------

export const WITHDRAW_STATUS: Record<WithdrawalStatus, { label: string; color: string; icon: IconName }> = {
  review: { label: '處理中', color: 'var(--warning)', icon: 'clock' },
  queued: { label: '出款中', color: 'var(--tint)', icon: 'arrow.up' },
  signed: { label: '出款中', color: 'var(--tint)', icon: 'arrow.up' },
  sent: { label: '出款中', color: 'var(--tint)', icon: 'arrow.up' },
  done: { label: '已到帳', color: 'var(--win)', icon: 'checkmark' },
  failed: { label: '沒有成功，已退回餘額', color: 'var(--loss)', icon: 'arrow.uturn.left' },
  rejected: { label: '未通過，已退回餘額', color: 'var(--loss)', icon: 'arrow.uturn.left' },
  cancelled: { label: '已取消，已退回餘額', color: 'var(--sys-gray)', icon: 'arrow.uturn.left' },
};

/** Still on its way (the list keeps refreshing while one of these is open). */
export function withdrawalInProgress(w: WithdrawalDTO): boolean {
  return w.status === 'review' || w.status === 'queued' || w.status === 'signed' || w.status === 'sent';
}

export function canCancelWithdrawal(w: WithdrawalDTO): boolean {
  return w.status === 'review' || w.status === 'queued';
}

// ---------- money data ----------

/** Every response here also carries the balance, which client.ts applies to the account. */
async function loadMoney(signal: AbortSignal): Promise<MoneyResponse> {
  try {
    return await getMoney(signal);
  } catch (e) {
    // Not allowed (guest, or not on the allow list) reads like a normal answer.
    if (e instanceof ApiFailure && e.code === 'FORBIDDEN') {
      return {
        ok: true, allowed: false, balance: accountStore.getSnapshot().account?.balance ?? 0, deposits: [], pending: [], withdrawals: [],
        depositAddress: null, withdrawAddresses: [], wagerDue: 0,
      };
    }
    throw e;
  }
}

const moneyListeners = new Set<(m: MoneyResponse) => void>();

/** Hand a fresh GET /api/wallet/money answer to the open sheets. */
function publishMoney(m: MoneyResponse): void {
  for (const l of [...moneyListeners]) l(m);
}

/** off: money is turned off · guest: sign in (wallet or Google) first · blocked: this account may not use money. */
export type MoneyGate = 'off' | 'loading' | 'guest' | 'blocked' | 'error' | 'ready';

export interface MoneyState {
  money: MoneyConfigDTO | null;
  gate: MoneyGate;
  data: MoneyResponse | undefined;
  error: string | null;
  reload: () => void;
  mutate: (fn: (d: MoneyResponse | undefined) => MoneyResponse | undefined) => void;
}

/** Money config + this account's deposits and withdrawals (fetched while `enabled`). */
export function useMoney(enabled: boolean): MoneyState {
  const { status, account, config } = useAccount();
  const money = config?.money ?? null;
  const signedIn = (account?.kind === 'wallet' && !!account.address) || account?.kind === 'google';
  const res = useResource(enabled && money && signedIn ? 'wallet/money' : null, loadMoney);
  const { mutate } = res;
  useEffect(() => {
    if (!enabled) return;
    const l = (m: MoneyResponse) => mutate(() => m);
    moneyListeners.add(l);
    return () => {
      moneyListeners.delete(l);
    };
  }, [enabled, mutate]);
  const gate: MoneyGate = !money
    ? 'off'
    : !account
      ? status === 'error'
        ? 'error'
        : 'loading'
      : !signedIn
        ? 'guest'
        : res.data
          ? res.data.allowed
            ? 'ready'
            : 'blocked'
          : res.error
            ? 'error'
            : 'loading';
  return { money, gate, data: res.data, error: res.error, reload: res.reload, mutate };
}

/** Re-run `fn` every `ms` while `active` and the page is visible. */
export function usePoll(active: boolean, ms: number, fn: () => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') ref.current();
    }, ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
}

// ---------- deposit flow ----------
// wallet (find the wallet, switch network) → confirm (the wallet asks the player) → sent
// (waiting for the network) → done / held / failed, or slow after ~3 minutes. Lives outside
// the sheet so closing it doesn't stop the balance from updating.

export type DepositStep = 'idle' | 'wallet' | 'confirm' | 'sent' | 'done' | 'held' | 'slow' | 'failed';

export interface DepositFlow {
  step: DepositStep;
  accountId: string | null;
  hash: string | null;
  symbol: string;
  amount: number;
}

const IDLE: DepositFlow = { step: 'idle', accountId: null, hash: null, symbol: '', amount: 0 };
let flow: DepositFlow = IDLE;
const flowListeners = new Set<() => void>();

function setFlow(next: DepositFlow): void {
  flow = next;
  for (const l of [...flowListeners]) l();
}

function subscribeFlow(l: () => void): () => void {
  flowListeners.add(l);
  return () => {
    flowListeners.delete(l);
  };
}

const getFlow = () => flow;

/** The signed-in account's deposit in progress (idle for anyone else). */
export function useDepositFlow(): DepositFlow {
  const f = useSyncExternalStore(subscribeFlow, getFlow, getFlow);
  const { account } = useAccount();
  return f.accountId !== null && f.accountId === account?.id ? f : IDLE;
}

/** The wallet is (or is about to be) asking the player: keep the sheet up. */
export function depositAsking(step: DepositStep): boolean {
  return step === 'wallet' || step === 'confirm';
}

/** Back to the form after a finished deposit; one still being confirmed keeps going. */
export function resetDepositFlow(): void {
  if (flow.step === 'done' || flow.step === 'held' || flow.step === 'slow' || flow.step === 'failed') setFlow(IDLE);
}

let depositRun = 0;

/** The wallet never answered: show the form again (a late answer is still handled, quietly). */
export function abandonDeposit(): void {
  if (!depositAsking(flow.step)) return;
  depositRun++;
  setFlow(IDLE);
}

export interface DepositRequest {
  /** The signed-in wallet. */
  address: string;
  money: MoneyConfigDTO;
  token: MoneyTokenDTO;
  amount: number;
  /** Where the coins go: the account's own deposit address when there is one, else the shared one. */
  to: string;
}

/** Ask the wallet to send the deposit, then follow it until it is credited. Throws when nothing was sent. */
export async function startDeposit(req: DepositRequest): Promise<void> {
  const accountId = accountStore.getSnapshot().account?.id ?? null;
  if (accountId === null || (flow.accountId === accountId && depositAsking(flow.step))) return;
  const run = ++depositRun;
  const mine = () => run === depositRun;
  const base = { accountId, hash: null, symbol: req.token.symbol, amount: req.amount };
  setFlow({ ...base, step: 'wallet' });
  try {
    const w = await findProviderFor(req.address);
    await ensureChain(w.provider, req.money.chainId);
    const hash = await sendTokenTransfer(w.provider, req.address, req.token, req.to, req.amount, () => {
      if (mine()) setFlow({ ...base, step: 'confirm' });
    });
    const sent: DepositFlow = { ...base, hash, step: 'sent' };
    const free = flow.step === 'idle' || flow.step === 'done' || flow.step === 'held' || flow.step === 'slow' || flow.step === 'failed';
    if (mine() || free) {
      setFlow(sent);
      void trackDeposit(sent);
    } else {
      // Sent after the player had already started another deposit: just tell the server.
      void reportDeposit(hash).catch(() => {});
    }
  } catch (e) {
    if (!mine()) return; // the player moved on; a late "declined" is not news
    if (flow.accountId === accountId && depositAsking(flow.step)) setFlow(IDLE);
    throw e;
  }
}

const TRACK_MS = 3 * 60_000;
const TRACK_EVERY_MS = 3000;
let trackSeq = 0;

type Outcome = Pick<DepositFlow, 'step' | 'symbol' | 'amount'> | null;

const sameHash = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const total = (list: { amount: number }[]) => Math.round(list.reduce((s, d) => s + d.amount, 0) * 100) / 100;

function outcomeFromMoney(m: MoneyResponse, f: DepositFlow): Outcome {
  const hash = f.hash ?? '';
  const pending = m.pending.find((p) => sameHash(p.txHash, hash));
  if (pending?.status === 'pending') return null;
  if (pending?.status === 'failed') return { step: 'failed', symbol: f.symbol, amount: f.amount };
  const rows = m.deposits.filter((d) => sameHash(d.txHash, hash));
  const credited = rows.filter((d) => d.status === 'credited');
  if (credited.length) return { step: 'done', symbol: credited[0].token, amount: total(credited) };
  if (rows.length) return { step: 'held', symbol: rows[0].token, amount: total(rows) };
  return null;
}

async function trackDeposit(f: DepositFlow): Promise<void> {
  const seq = ++trackSeq;
  const alive = () => seq === trackSeq && accountStore.getSnapshot().account?.id === f.accountId;
  const until = Date.now() + TRACK_MS;
  let report: 'todo' | 'done' | 'skip' = 'todo';
  for (;;) {
    let outcome: Outcome = null;
    if (report === 'todo') {
      try {
        const r = await reportDeposit(f.hash ?? '');
        report = 'done';
        if (r.status === 'failed') outcome = { step: 'failed', symbol: f.symbol, amount: f.amount };
        else if (r.status === 'done' && r.credited.length) outcome = { step: 'done', symbol: r.credited[0].token, amount: total(r.credited) };
      } catch (e) {
        // Refused (not a connection problem): don't ask again — the server also finds deposits by itself.
        if (e instanceof ApiFailure && e.status >= 400 && e.status < 500 && e.code !== 'RATE_LIMITED') report = 'skip';
      }
    } else {
      try {
        const m = await getMoney();
        if (alive()) {
          publishMoney(m);
          outcome = outcomeFromMoney(m, f);
        }
      } catch {
        /* try again next round */
      }
    }
    if (!alive()) return;
    if (outcome) {
      finishDeposit({ ...f, ...outcome });
      return;
    }
    if (Date.now() > until) {
      setFlow({ ...f, step: 'slow' });
      bumpData();
      return;
    }
    await new Promise((r) => setTimeout(r, TRACK_EVERY_MS));
    if (!alive()) return;
  }
}

function finishDeposit(f: DepositFlow): void {
  setFlow(f);
  if (f.step === 'done') {
    haptic('success');
    sfx('coin');
    showBanner({ title: t('已入帳 ＋{amount} {symbol}', { amount: fmtMoney(f.amount), symbol: f.symbol }), subtitle: t('已加到餘額'), tone: 'win', icon: 'arrow.down', iconColor: 'var(--win)' });
  } else if (f.step === 'held') {
    showBanner({ title: t('這筆儲值需要人工確認'), subtitle: t('確認後就會加到餘額'), icon: 'clock', iconColor: 'var(--warning)', duration: 4000 });
  } else if (f.step === 'failed') {
    haptic('error');
    showBanner({ title: t('儲值沒有成功'), subtitle: t('錢還在你的錢包裡'), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
  }
  bumpData();
}

// ---------- telling the player what the wallet said ----------

function alertOk(title: string, message: string) {
  return showAlert({ title, message, actions: [{ label: t('好'), value: true, tone: 'primary' }] });
}

export interface WalletErrorContext {
  /** The signed-in wallet. */
  address: string;
  money: MoneyConfigDTO;
  symbol: string;
  /** No wallet here holds the address: show how to open Voxa Bet inside it. */
  onNoWallet: () => void;
  /** Banner for anything unexpected. */
  fallback?: string;
}

/** Declined → a quiet 「你取消了」; known problems → a short explanation; anything else → a banner. */
export async function showWalletError(e: unknown, ctx: WalletErrorContext): Promise<void> {
  if (isUserRejection(e)) {
    showBanner({ title: t('你取消了'), icon: 'xmark', iconColor: 'var(--sys-gray)' });
    return;
  }
  const problem = e instanceof WalletIssue ? e.problem : /insufficient funds/i.test(String((e as Error | null)?.message ?? '')) ? 'no-fee' : null;
  haptic('error');
  const chain = ctx.money.chainName;
  switch (problem) {
    case 'no-wallet':
      ctx.onNoWallet();
      return;
    case 'other-account':
      await alertOk(t('請切換錢包帳戶'), t('你是用 {address} 登入 Voxa Bet 的。請在錢包裡切換到這個帳戶，再試一次。', { address: shortAddress(ctx.address) }));
      return;
    case 'network':
      await alertOk(t('請切換到 {chain}', { chain }), t('錢包沒有切換到 {chain}。請在錢包裡切換網路，再試一次。', { chain }));
      return;
    case 'busy':
      await alertOk(t('錢包裡還有一個請求'), t('請先打開錢包，確認或取消上一個請求，再回來試一次。'));
      return;
    case 'low-balance': {
      const have = e instanceof WalletIssue ? (e.have ?? 0) : 0;
      const tip = ctx.money.testTokens ? t('可以先用下方的「領取測試 {symbol}」領一些。', { symbol: ctx.symbol }) : t('請調整金額，或先把 {symbol} 轉進這個錢包。', { symbol: ctx.symbol });
      await alertOk(t('錢包裡的 {symbol} 不夠', { symbol: ctx.symbol }), t('你的錢包目前有 {have} {symbol}。{tip}', { have: fmtMoney(have), symbol: ctx.symbol, tip }));
      return;
    }
    case 'faucet-cooldown': {
      const issue = e as WalletIssue;
      const at = issue.until ? new Date(issue.until).toLocaleTimeString(intlLocale(), { hour: 'numeric', minute: '2-digit' }) : t('一小時');
      const have = issue.have !== undefined ? t('你的錢包已經有 {have} 測試 {symbol}，可以直接儲值。', { have: fmtMoney(issue.have), symbol: ctx.symbol }) : '';
      await alertOk(t('這小時已經領過了'), t('{have}每個錢包每小時可以領一次，{at} 後可以再領。', { have, at }));
      return;
    }
    case 'no-fee': {
      const test = ctx.money.testTokens;
      const go = await showAlert({
        title: t('需要一點 BNB 付手續費'),
        message: test
          ? t('每次轉帳都要付一點手續費。測試網用的 BNB 可以到 BNB Chain 官方網站免費領取，領到後再試一次。')
          : t('每次轉帳都要付一點手續費。請先在錢包裡準備少量 BNB，再試一次。'),
        actions: test
          ? [
              { label: t('好'), value: false, tone: 'cancel' },
              { label: t('免費領取'), value: true, tone: 'primary' },
            ]
          : [{ label: t('好'), value: false, tone: 'primary' }],
      });
      if (go) openExternal(TEST_BNB_URL);
      return;
    }
  }
  showBanner({
    title: e instanceof ApiFailure ? e.message : (ctx.fallback ?? t('錢包沒有送出，請再試一次')),
    tone: 'error',
    icon: 'exclamationmark.triangle',
    iconColor: 'var(--loss)',
  });
}

// ---------- panels ----------

/** Centered icon + title + text (+ action) at the top of a sheet. */
export function MoneyHero({ icon, color, title, text, badge, children }: { icon: IconName; color: string; title: string; text?: string; badge?: string; children?: ReactNode }) {
  return (
    <div className="money-hero">
      <span className="money-hero-icon" style={{ background: color }}>
        <Icon name={icon} size={32} weight={1.8} />
      </span>
      {badge ? <Badge color="var(--tint)">{badge}</Badge> : null}
      <div className="t-title2">{title}</div>
      {text ? <p className="t-subhead t-2 t-pretty money-hero-text">{text}</p> : null}
      {children ? <div className="money-hero-action">{children}</div> : null}
    </div>
  );
}

/** What to show instead of the form: sign in first, not allowed, loading, can't connect. */
export function MoneyNotice({ state, purpose, onSignIn }: { state: MoneyState; purpose: 'deposit' | 'withdraw'; onSignIn: () => void }) {
  const verb = purpose === 'deposit' ? t('儲值') : t('提領');
  const names = state.money ? tokenNames(state.money) : 'USDT';
  switch (state.gate) {
    case 'guest':
      return (
        <MoneyHero
          icon="wallet"
          color="var(--tint)"
          title={t('登入後就能{verb}', { verb })}
          text={
            purpose === 'deposit'
              ? t('用 Google 或錢包登入後，你會有一個自己的儲值地址，從交易所或任何錢包轉 {names} 進來就會加到餘額。', { names })
              : t('用 Google 或錢包登入後，就能把餘額提領到你自己的錢包。登入不會花任何費用。')
          }
        >
          <div className="money-signin">
            <GoogleButton />
            <Button size="large" full tone="gray" icon="wallet" onClick={onSignIn}>
              {t('用錢包登入')}
            </Button>
          </div>
        </MoneyHero>
      );
    case 'blocked':
      return (
        <MoneyHero icon="lock" color="var(--sys-gray)" title={t('這個帳號還不能{verb}', { verb })} text={t('儲值和提領目前只開放給部分帳號，開放後就能使用。')}>
          <Button tone="gray" icon="wallet" onClick={onSignIn}>
            {t('換一個錢包登入')}
          </Button>
        </MoneyHero>
      );
    case 'error':
      return (
        <MoneyHero icon="wifi.slash" color="var(--sys-gray)" title={t('暫時連不上')} text={state.error ?? t('請確認網路連線，稍後再試一次。')}>
          <Button tone="gray" onClick={state.reload}>
            {t('再試一次')}
          </Button>
        </MoneyHero>
      );
    case 'loading':
      return (
        <div className="money-loading">
          <ActivityIndicator size={26} />
        </div>
      );
    default:
      return null;
  }
}
