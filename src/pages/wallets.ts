// Wallet sign-in shared by the 連接錢包 sheet and the home page login card:
// the wallets we know, the ones this browser offers (EIP-6963), WalletConnect for
// wallets that aren't in this browser (./walletconnect, loaded only when used),
// opening Voxa Bet inside a wallet app on phones, and the connect → sign → server check flow.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AccountDTO } from '../../shared/api-types';
import { showAlert, showBanner } from '../ui/feedback';
import { accountStore, onLogout, signIn } from '../api/account';
import { requestSignInMessage } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { t } from '../lib/i18n';

export interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  isMetaMask?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isOkxWallet?: boolean;
  isBinance?: boolean;
  isCoinbaseWallet?: boolean;
  isBitKeep?: boolean;
}

export interface Detected {
  id: string;
  name: string;
  icon: string;
  provider: Eip1193;
  /** The KNOWN wallet this is, if any. */
  known?: string;
}

export interface Known {
  id: string;
  name: string;
  /** Short name under the logo on the home card. */
  short: string;
  icon: string;
  /** EIP-6963 rdns values this wallet announces itself with. */
  rdns: string[];
  /** Opens a page inside the wallet app (phones). */
  deepLink?: (url: string) => string;
  /**
   * The wallet app's WalletConnect link (`mobile_link` in the WalletConnect registry, the same one
   * WalletConnect's own AppKit opens): `<wc>wc?uri=…` asks to connect, `<wc>wc?requestId=…` shows a request.
   * An app link never takes the player away from Voxa Bet when the app isn't installed.
   */
  wc?: string;
  /** Where to get the wallet (computers). */
  download: string;
}

export const KNOWN: Known[] = [
  {
    id: 'metamask',
    name: 'MetaMask',
    short: 'MetaMask',
    icon: '/assets/logos/metamask.svg',
    rdns: ['io.metamask', 'io.metamask.mobile'],
    deepLink: (url) => `https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, '')}`,
    wc: 'metamask://',
    download: 'https://metamask.io/download/',
  },
  {
    id: 'trust',
    name: 'Trust Wallet',
    short: 'Trust',
    icon: '/assets/logos/trustwallet.svg',
    rdns: ['com.trustwallet.app'],
    deepLink: (url) => `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(url)}`,
    wc: 'trust://',
    download: 'https://trustwallet.com/download',
  },
  {
    id: 'okx',
    name: 'OKX Wallet',
    short: 'OKX',
    icon: '/assets/logos/okx.svg',
    rdns: ['com.okex.wallet'],
    deepLink: (url) => `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`)}`,
    wc: 'okex://main/',
    download: 'https://www.okx.com/web3',
  },
  {
    id: 'coinbase',
    name: 'Coinbase Wallet',
    short: 'Coinbase',
    icon: '/assets/logos/coinbase.svg',
    rdns: ['com.coinbase.wallet'],
    deepLink: (url) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}`,
    // No WalletConnect app link in the registry: phones open Voxa Bet inside the app instead.
    download: 'https://www.coinbase.com/wallet/downloads',
  },
  {
    id: 'bitget',
    name: 'Bitget Wallet',
    short: 'Bitget',
    icon: '/assets/logos/bitget.svg',
    rdns: ['com.bitget.web3'],
    deepLink: (url) => `https://bkcode.vip?action=dapp&url=${encodeURIComponent(url)}`,
    wc: 'bitkeep://',
    download: 'https://web3.bitget.com/en/wallet-download',
  },
  {
    id: 'binance',
    name: 'Binance Wallet',
    short: 'Binance',
    icon: '/assets/logos/binance.svg',
    rdns: ['com.binance.wallet'],
    wc: 'bnc://app.binance.com/cedefi/',
    download: 'https://www.binance.com/web3wallet',
  },
];

const KNOWN_BY_ID = new Map(KNOWN.map((k) => [k.id, k]));

declare global {
  interface Window {
    ethereum?: Eip1193 & { providers?: Eip1193[] };
    /** Binance app's in-app browser. */
    binancew3w?: { ethereum?: Eip1193 };
  }
}

/** Phones and tablets (iPadOS Safari says "Macintosh", but has a touch screen). */
export const isPhone = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** Which KNOWN wallet an announced wallet is (by rdns, then by name). */
function knownIdOf(rdns: string, name: string): string | undefined {
  const byRdns = KNOWN.find((k) => k.rdns.includes(rdns));
  if (byRdns) return byRdns.id;
  const n = name.toLowerCase();
  return KNOWN.find((k) => n.includes(k.short.toLowerCase()))?.id;
}

/** Name for a wallet found only as window.ethereum (no EIP-6963). */
function injectedName(p: Eip1193): { id: string; name: string; icon: string; known?: string } {
  const pick = (id: string) => {
    const k = KNOWN_BY_ID.get(id)!;
    return { id, name: k.name, icon: k.icon, known: id };
  };
  if (p.isOkxWallet) return pick('okx');
  if (p.isTrust || p.isTrustWallet) return pick('trust');
  if (p.isBinance) return pick('binance');
  if (p.isBitKeep) return pick('bitget');
  if (p.isCoinbaseWallet) return pick('coinbase');
  if (p.isMetaMask) return pick('metamask');
  return { id: 'browser', name: t('瀏覽器錢包'), icon: '' };
}

/** Wallets found only as window.ethereum (and Binance's in-app browser), for browsers without EIP-6963. */
function addInjected(found: Map<string, Detected>): void {
  const providers = window.ethereum ? (window.ethereum.providers?.length ? window.ethereum.providers : [window.ethereum]) : [];
  for (const p of providers) {
    const n = injectedName(p);
    if (!found.has(n.id)) found.set(n.id, { ...n, provider: p });
  }
  const bn = window.binancew3w?.ethereum;
  if (bn && !found.has('binance')) found.set('binance', { id: 'binance', name: 'Binance Wallet', icon: '/assets/logos/binance.svg', known: 'binance', provider: bn });
}

type Announcement = CustomEvent<{ info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193 }>;

function addAnnounced(found: Map<string, Detected>, e: Event): boolean {
  const d = (e as Announcement).detail;
  if (!d?.provider || !d.info) return false;
  const id = d.info.rdns || d.info.uuid;
  found.set(id, { id, name: d.info.name, icon: d.info.icon, provider: d.provider, known: knownIdOf(d.info.rdns, d.info.name) });
  return true;
}

/** Wallets the browser offers right now (EIP-6963, falling back to window.ethereum). */
export function useDetectedWallets(enabled: boolean): Detected[] {
  const [list, setList] = useState<Detected[]>([]);
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const found = new Map<string, Detected>();
    const onAnnounce = (e: Event) => {
      if (addAnnounced(found, e)) setList([...found.values()]);
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    const t = window.setTimeout(() => {
      if (found.size > 0) return;
      addInjected(found);
      setList([...found.values()]);
    }, 350);
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      window.clearTimeout(t);
    };
  }, [enabled]);
  return list;
}

/** Same as useDetectedWallets, outside React: the wallets found within `waitMs`. */
export function detectWallets(waitMs = 300): Promise<Detected[]> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve([]);
      return;
    }
    const found = new Map<string, Detected>();
    const onAnnounce = (e: Event) => void addAnnounced(found, e);
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    window.setTimeout(() => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      if (found.size === 0) addInjected(found);
      resolve([...found.values()]);
    }, waitMs);
  });
}

export function utf8Hex(s: string): string {
  return '0x' + Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('');
}

function rejected(e: unknown): boolean {
  const code = (e as { code?: number } | null)?.code;
  return code === 4001 || (code === -32603 && /reject|denied|cancel/i.test(String((e as Error).message)));
}

/** The network Voxa Bet runs on (from the server), for wallets that don't say theirs. */
export function appChainId(): number {
  return accountStore.getSnapshot().config?.network.chainId ?? 97;
}

export type SignInStep = 'connecting' | 'signing' | 'checking';

export const STEP_TEXT: Record<SignInStep, string> = {
  connecting: '請在錢包裡允許連接…',
  signing: '請在錢包裡按「簽名」…',
  checking: '確認中…',
};

/** Connect, sign the sign-in message and log in as the wallet's account. Throws on failure (see signInErrorText). */
export async function signInWithWallet(w: Detected, onStep: (s: SignInStep) => void): Promise<AccountDTO> {
  onStep('connecting');
  const accounts = (await w.provider.request({ method: 'eth_requestAccounts' })) as string[];
  const address = accounts?.[0];
  if (!address) throw new Error('no account');
  const chainId = (await chainOf(w.provider)) ?? appChainId();
  const { message } = await requestSignInMessage({ address, chainId });
  onStep('signing');
  const signature = (await w.provider.request({ method: 'personal_sign', params: [utf8Hex(message), address] })) as string;
  onStep('checking');
  const account = await signIn(message, signature);
  rememberWallet(w);
  return account;
}

export function signInErrorText(e: unknown): string {
  return isUserRejection(e) ? t('你取消了這次連接。') : e instanceof ApiFailure ? e.message : t('沒有連上錢包，請再試一次。');
}

// ---------- opening Voxa Bet inside a wallet app ----------

const LOGIN_PARAM = 'login';

/** Wallet this page was opened for (?login=<id>, added by openInWallet), read once at load and removed from the address. */
let loginRequest: string | null = (() => {
  if (typeof window === 'undefined') return null;
  try {
    const u = new URL(window.location.href);
    const id = u.searchParams.get(LOGIN_PARAM);
    if (!id) return null;
    u.searchParams.delete(LOGIN_PARAM);
    window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
    return KNOWN_BY_ID.has(id) ? id : null;
  } catch {
    return null;
  }
})();

/** The pending ?login=<id> request (only the first caller gets it). */
export function takeLoginRequest(): string | null {
  const id = loginRequest;
  loginRequest = null;
  return id;
}

/** Phones: open Voxa Bet at `path` inside the wallet app, which then asks to sign in. Computers: offer the download. */
export async function openInWallet(k: Known, path = window.location.pathname): Promise<void> {
  const url = `${window.location.origin}${path}?${LOGIN_PARAM}=${k.id}`;
  if (isPhone() && k.deepLink) {
    window.location.href = k.deepLink(url);
    return;
  }
  if (isPhone()) {
    const plain = window.location.origin + path;
    const copy = await showAlert({
      title: t('在 {name} 裡開啟', { name: k.name }),
      message: t('打開 {name}，在它的瀏覽器貼上這個網址：{plain}', { name: k.name, plain }),
      actions: [
        { label: t('好'), value: false, tone: 'cancel' },
        { label: t('複製網址'), value: true, tone: 'primary' },
      ],
    });
    if (copy) {
      await navigator.clipboard?.writeText(plain).catch(() => {});
      showBanner({ title: t('網址已複製'), icon: 'copy' });
    }
    return;
  }
  const go = await showAlert({
    title: t('沒有找到 {name}', { name: k.name }),
    message: t('請先在這個瀏覽器安裝 {name}，裝好後重新整理這一頁。', { name: k.name }),
    actions: [
      { label: t('取消'), value: false, tone: 'cancel' },
      { label: t('前往下載'), value: true, tone: 'primary' },
    ],
  });
  if (go) window.open(k.download, '_blank', 'noopener');
}

// ---------- WalletConnect: wallets that aren't in this browser ----------
// Phones (Safari, Chrome…): the wallet app opens to approve and sign, then the player comes back and
// stays signed in here. Computers without the extension: a code to scan with the phone's wallet.
// The library and its screens are in ./walletconnect, loaded only when used. The session is kept by
// the library; WC_KEY only says that this browser signed in with one, so it is worth restoring.

const WC_KEY = 'starbox.wc';

export interface WalletConnectMemo {
  /** KNOWN id of the wallet app. */
  wallet: string;
  address: string;
}

/** Phones: wallets with a WalletConnect app link. Computers: any of them (scanned with the phone). */
export function canUseWalletConnect(k: Known): boolean {
  return isPhone() ? !!k.wc : true;
}

export function rememberedWalletConnect(): WalletConnectMemo | null {
  try {
    const v = JSON.parse(localStorage.getItem(WC_KEY) ?? 'null') as Partial<WalletConnectMemo> | null;
    return v && typeof v.wallet === 'string' && typeof v.address === 'string' ? { wallet: v.wallet, address: v.address } : null;
  } catch {
    return null;
  }
}

export function rememberWalletConnect(m: WalletConnectMemo | null): void {
  try {
    if (m) localStorage.setItem(WC_KEY, JSON.stringify(m));
    else localStorage.removeItem(WC_KEY);
  } catch {
    /* private mode */
  }
}

export const loadWalletConnect = () => import('./walletconnect');

/** Sign in through WalletConnect (shows its own sheet). Throws like signInWithWallet. */
export async function signInWithWalletConnect(k: Known, onStep: (s: SignInStep) => void): Promise<AccountDTO> {
  onStep('connecting');
  const wc = await loadWalletConnect();
  return wc.signInWithWalletConnect(k, onStep);
}

/** Connect the signed-in wallet again through WalletConnect (e.g. to deposit). Throws WalletIssue('other-account') for another account. */
export async function connectWalletConnect(k: Known, address: string): Promise<void> {
  const wc = await loadWalletConnect();
  await wc.connectWalletConnect(k, address);
}

/** The remembered WalletConnect session, if it holds `want` (other = it holds another account). */
async function walletConnectFor(want: string): Promise<{ wallet: Detected | null; other: boolean }> {
  if (!rememberedWalletConnect()) return { wallet: null, other: false };
  try {
    const w = await (await loadWalletConnect()).restoreWalletConnect();
    if (!w) return { wallet: null, other: false };
    const accounts = await w.provider.request({ method: 'eth_accounts' });
    if (hasAccount(accounts, want)) return { wallet: w, other: false };
    return { wallet: null, other: Array.isArray(accounts) && accounts.length > 0 };
  } catch {
    return { wallet: null, other: false };
  }
}

/** Logout: end the WalletConnect session too. */
async function endWalletConnect(): Promise<void> {
  if (!rememberedWalletConnect()) return;
  rememberWalletConnect(null);
  try {
    await (await loadWalletConnect()).disconnectWalletConnect();
  } catch {
    /* the wallet drops it on its own later */
  }
}

if (typeof window !== 'undefined') {
  onLogout(endWalletConnect);
  onLogout(endCoinbase);
  // Signed in with WalletConnect before: reconnect once the page is idle, so a deposit finds the wallet right away.
  if (rememberedWalletConnect()) {
    const restore = () => void loadWalletConnect().then((wc) => wc.restoreWalletConnect()).catch(() => {});
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(restore, { timeout: 5000 });
    else window.setTimeout(restore, 2000);
  }
}

// ---------- Coinbase: its own connect window (Smart Wallet with a passkey, or the Coinbase Wallet app) ----------
// ./coinbase holds Coinbase's library, loaded only when the Coinbase tile shows (preloadCoinbase) or is tapped.
// The window has to open straight from the tap, so a tap with the library already loaded connects at once.

const CB_KEY = 'starbox.cb';
type CoinbaseModule = typeof import('./coinbase');
let coinbaseModule: CoinbaseModule | null = null;
let coinbaseLoading: Promise<CoinbaseModule> | null = null;

function loadCoinbase(): Promise<CoinbaseModule> {
  coinbaseLoading ??= import('./coinbase').then(
    (m) => (coinbaseModule = m),
    (e: unknown) => {
      coinbaseLoading = null;
      throw e;
    },
  );
  return coinbaseLoading;
}

/** Load Coinbase's library ahead of the tap (when the page is idle). */
export function preloadCoinbase(): void {
  if (coinbaseModule || coinbaseLoading || typeof window === 'undefined') return;
  const go = () => void loadCoinbase().catch(() => {});
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 3000 });
  else window.setTimeout(go, 1500);
}

/** Wallets signed in through Coinbase's window instead of WalletConnect or their in-app browser. */
export function usesCoinbaseWindow(k: Known): boolean {
  return k.id === 'coinbase';
}

/**
 * Sign in with Coinbase's window. Call straight from the tap. When the library can't load, phones
 * fall back to opening Voxa Bet inside the Coinbase app (resolves null then). Throws like signInWithWallet.
 */
export async function signInWithCoinbase(k: Known, onStep: (s: SignInStep) => void, path?: string): Promise<AccountDTO | null> {
  let m = coinbaseModule;
  if (!m) {
    onStep('connecting');
    try {
      m = await loadCoinbase();
    } catch {
      if (!isPhone()) throw new Error('coinbase unavailable');
      await openInWallet(k, path);
      return null;
    }
  }
  const account = await m.startCoinbaseSignIn(onStep);
  try {
    localStorage.setItem(CB_KEY, '1');
  } catch {
    /* private mode */
  }
  return account;
}

/** Logout: end the Coinbase connection too. */
async function endCoinbase(): Promise<void> {
  try {
    if (!localStorage.getItem(CB_KEY)) return;
    localStorage.removeItem(CB_KEY);
    await (await loadCoinbase()).disconnectCoinbase();
  } catch {
    /* nothing to end */
  }
}

/** 「打開 MetaMask」 while a WalletConnect request waits in the wallet app (phones). */
export interface WalletAppPrompt {
  name: string;
  open: () => void;
}

let appPrompt: WalletAppPrompt | null = null;
const appPromptListeners = new Set<() => void>();

export function setWalletAppPrompt(p: WalletAppPrompt | null): void {
  appPrompt = p;
  for (const l of [...appPromptListeners]) l();
}

export function useWalletAppPrompt(): WalletAppPrompt | null {
  return useSyncExternalStore(
    (l) => {
      appPromptListeners.add(l);
      return () => {
        appPromptListeners.delete(l);
      };
    },
    () => appPrompt,
    () => appPrompt,
  );
}

// ---------- money: the signed-in wallet in this browser, its network, token transfers ----------
// Used by 儲值 (deposit = a token transfer from the signed-in wallet to the deposit address).

const LAST_WALLET_KEY = 'starbox.lastWallet';

/** Remember which wallet signed in, so a later deposit asks that one first. */
function rememberWallet(w: Detected): void {
  try {
    localStorage.setItem(LAST_WALLET_KEY, w.known ?? w.id);
  } catch {
    /* private mode */
  }
}

function lastWallet(): string | null {
  try {
    return localStorage.getItem(LAST_WALLET_KEY);
  } catch {
    return null;
  }
}

/** Why a wallet step can't go on (see the sheets for the wording). */
export type WalletProblem =
  | 'no-wallet' // no wallet in this browser holds the signed-in address
  | 'other-account' // the wallet is on a different account
  | 'network' // the wallet can't switch to the right network
  | 'busy' // the wallet still has an unanswered request open
  | 'low-balance' // not enough of the token in the wallet (`have`)
  | 'no-fee' // no BNB for the network fee
  | 'faucet-cooldown'; // test coins already claimed this hour (`have` = wallet balance, `until` = next claim, ms)

export class WalletIssue extends Error {
  problem: WalletProblem;
  /** low-balance / faucet-cooldown: what the wallet holds (2 decimals). */
  have?: number;
  /** faucet-cooldown: when the next claim opens (ms). */
  until?: number;
  constructor(problem: WalletProblem, have?: number, until?: number) {
    super(problem);
    this.problem = problem;
    this.have = have;
    this.until = until;
  }
}

function errorCode(e: unknown): number | undefined {
  const x = e as { code?: unknown; data?: { originalError?: { code?: unknown } } } | null;
  const c = x?.code ?? x?.data?.originalError?.code;
  return typeof c === 'number' ? c : undefined;
}

/** The player declined in the wallet (closed the request). 5000 = declined, as WalletConnect reports it. */
export function isUserRejection(e: unknown): boolean {
  if (rejected(e) || errorCode(e) === 5000 || (e as { data?: { originalError?: { code?: unknown } } } | null)?.data?.originalError?.code === 4001) return true;
  return /user (rejected|denied|cancel)|rejected by user|request rejected|cancell?ed by user/i.test(String((e as Error | null)?.message ?? ''));
}

/** -32002: the wallet already shows a request of this kind. */
function busy(e: unknown): boolean {
  return errorCode(e) === -32002;
}

function hasAccount(accounts: unknown, want: string): boolean {
  return Array.isArray(accounts) && accounts.some((a) => typeof a === 'string' && a.toLowerCase() === want);
}

/**
 * The wallet that holds `address`: one in this browser, or the WalletConnect session this browser
 * signed in with. Wallets already connected to Voxa Bet answer quietly; otherwise each wallet in the
 * browser is asked to connect (the one used to sign in first).
 * Throws WalletIssue ('no-wallet' | 'other-account' | 'busy') or the wallet's own error (declined).
 */
export async function findProviderFor(address: string): Promise<Detected> {
  const want = address.toLowerCase();
  const [wallets, wc] = await Promise.all([detectWallets(), walletConnectFor(want)]);
  for (const w of wallets) {
    try {
      if (hasAccount(await w.provider.request({ method: 'eth_accounts' }), want)) return w;
    } catch {
      /* locked, or won't answer without asking */
    }
  }
  if (wc.wallet) return wc.wallet;
  if (wallets.length === 0) throw new WalletIssue(wc.other ? 'other-account' : 'no-wallet');
  const last = lastWallet();
  const first = (w: Detected) => (last && (w.known === last || w.id === last) ? 1 : 0);
  const ordered = [...wallets].sort((a, b) => first(b) - first(a));
  let other = wc.other;
  let failure: unknown = null;
  for (const w of ordered) {
    try {
      if (hasAccount(await w.provider.request({ method: 'eth_requestAccounts' }), want)) return w;
      other = true;
    } catch (e) {
      if (isUserRejection(e)) throw e;
      if (busy(e)) throw new WalletIssue('busy');
      failure = e;
    }
  }
  if (other) throw new WalletIssue('other-account');
  throw failure ?? new WalletIssue('no-wallet');
}

interface AddChainParams {
  chainId: string;
  chainName: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcUrls: string[];
  blockExplorerUrls: string[];
}

/** Networks Voxa Bet can add to a wallet that doesn't know them yet. */
const ADD_CHAIN: Record<number, AddChainParams> = {
  56: {
    chainId: '0x38',
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'],
    blockExplorerUrls: ['https://bscscan.com'],
  },
  97: {
    chainId: '0x61',
    chainName: 'BNB Smart Chain Testnet',
    nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
    rpcUrls: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545', 'https://bsc-testnet-rpc.publicnode.com'],
    blockExplorerUrls: ['https://testnet.bscscan.com'],
  },
  137: {
    chainId: '0x89',
    chainName: 'Polygon Mainnet',
    nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
    rpcUrls: ['https://polygon-bor-rpc.publicnode.com'],
    blockExplorerUrls: ['https://polygonscan.com'],
  },
  80002: {
    chainId: '0x13882',
    chainName: 'Polygon Amoy Testnet',
    nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
    rpcUrls: ['https://polygon-amoy-bor-rpc.publicnode.com', 'https://rpc-amoy.polygon.technology'],
    blockExplorerUrls: ['https://amoy.polygonscan.com'],
  },
  8453: {
    chainId: '0x2105',
    chainName: 'Base',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
    blockExplorerUrls: ['https://basescan.org'],
  },
  84532: {
    chainId: '0x14a34',
    chainName: 'Base Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'],
    blockExplorerUrls: ['https://sepolia.basescan.org'],
  },
  1: {
    chainId: '0x1',
    chainName: 'Ethereum Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-rpc.publicnode.com'],
    blockExplorerUrls: ['https://etherscan.io'],
  },
  11155111: {
    chainId: '0xaa36a7',
    chainName: 'Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com'],
    blockExplorerUrls: ['https://sepolia.etherscan.io'],
  },
  10: {
    chainId: '0xa',
    chainName: 'OP Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://optimism-rpc.publicnode.com'],
    blockExplorerUrls: ['https://optimistic.etherscan.io'],
  },
  11155420: {
    chainId: '0xaa37dc',
    chainName: 'OP Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://optimism-sepolia-rpc.publicnode.com'],
    blockExplorerUrls: ['https://sepolia-optimism.etherscan.io'],
  },
  42161: {
    chainId: '0xa4b1',
    chainName: 'Arbitrum One',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://arbitrum-one-rpc.publicnode.com'],
    blockExplorerUrls: ['https://arbiscan.io'],
  },
  421614: {
    chainId: '0x66eee',
    chainName: 'Arbitrum Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://arbitrum-sepolia-rpc.publicnode.com'],
    blockExplorerUrls: ['https://sepolia.arbiscan.io'],
  },
};

export async function chainOf(p: Eip1193): Promise<number | null> {
  try {
    const v = await p.request({ method: 'eth_chainId' });
    const n = typeof v === 'string' ? Number.parseInt(v, 16) : typeof v === 'number' ? v : NaN;
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Some wallets report the new network a moment after the switch resolves. */
async function settledChain(p: Eip1193, chainId: number): Promise<number | null> {
  let n = await chainOf(p);
  for (let i = 0; i < 4 && n !== null && n !== chainId; i++) {
    await new Promise((r) => setTimeout(r, 250));
    n = await chainOf(p);
  }
  return n;
}

/** Turn a wallet error into: rethrow when declined, WalletIssue otherwise. */
function asIssue(e: unknown, problem: WalletProblem): unknown {
  if (isUserRejection(e)) return e;
  return new WalletIssue(busy(e) ? 'busy' : problem);
}

/**
 * Put the wallet on `chainId`: switch, adding the network first when the wallet doesn't know it.
 * Throws the wallet's error when the player declines, WalletIssue('network' | 'busy') otherwise.
 */
export async function ensureChain(p: Eip1193, chainId: number): Promise<void> {
  if ((await chainOf(p)) === chainId) return;
  const hex = `0x${chainId.toString(16)}`;
  try {
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
  } catch (e) {
    const add = ADD_CHAIN[chainId];
    if (isUserRejection(e) || busy(e) || !add) throw asIssue(e, 'network');
    // 4902 (or a wrapped error) = the wallet doesn't know this network yet: add it.
    try {
      await p.request({ method: 'wallet_addEthereumChain', params: [add] });
      if ((await settledChain(p, chainId)) !== chainId) await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
    } catch (err) {
      throw asIssue(err, 'network');
    }
  }
  const now = await settledChain(p, chainId);
  if (now !== null && now !== chainId) throw new WalletIssue('network');
}

function bigFromHex(v: unknown): bigint | null {
  return typeof v === 'string' && /^0x[0-9a-fA-F]+$/.test(v) ? BigInt(v) : null;
}

/** Base units → amount, rounded down to the cent. */
export function rawToAmount(raw: bigint, decimals: number): number {
  const scale = 10n ** BigInt(Math.max(0, decimals - 2));
  return Number(raw / scale) / 100;
}

/** How much of a token `owner` holds, in base units (null when the wallet can't tell). */
export async function tokenBalance(p: Eip1193, token: string, owner: string): Promise<bigint | null> {
  try {
    const { balanceOfData } = await import('./chain-calls');
    return bigFromHex(await p.request({ method: 'eth_call', params: [{ to: token, data: balanceOfData(owner) }, 'latest'] }));
  } catch {
    return null;
  }
}

/** BNB (for the network fee) held by `owner`, in base units (null when the wallet can't tell). */
export async function feeBalance(p: Eip1193, owner: string): Promise<bigint | null> {
  try {
    return bigFromHex(await p.request({ method: 'eth_getBalance', params: [owner, 'latest'] }));
  } catch {
    return null;
  }
}

/** Send on `chainId` only: the wallet must still be on it right before sending (a player can switch networks
 *  in the wallet meanwhile), and the request names it so wallets that check refuse a mismatch. */
async function sendTransaction(p: Eip1193, chainId: number, tx: { from: string; to: string; data: string }): Promise<string> {
  if ((await chainOf(p)) !== chainId) throw new WalletIssue('network');
  let hash: unknown;
  try {
    hash = await p.request({ method: 'eth_sendTransaction', params: [{ ...tx, value: '0x0', chainId: `0x${chainId.toString(16)}` }] });
  } catch (e) {
    if (busy(e)) throw new WalletIssue('busy');
    throw e;
  }
  if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error('The wallet returned no transaction hash');
  return hash;
}

export interface TokenRef {
  address: string;
  decimals: number;
}

/**
 * Deposit step: checks the wallet holds `amount` of the token and some BNB for the fee
 * (skipped when the wallet can't tell), then asks it to send transfer(to, amount).
 * Resolves with the transaction hash as soon as the wallet has sent it.
 */
export async function sendTokenTransfer(p: Eip1193, chainId: number, from: string, token: TokenRef, to: string, amount: number, onAsk?: () => void): Promise<string> {
  const { toRaw, transferData } = await import('./chain-calls');
  const raw = toRaw(amount, token.decimals);
  const [have, fee] = await Promise.all([tokenBalance(p, token.address, from), feeBalance(p, from)]);
  if (have !== null && have < raw) throw new WalletIssue('low-balance', rawToAmount(have, token.decimals));
  if (fee !== null && fee === 0n) throw new WalletIssue('no-fee');
  onAsk?.();
  return sendTransaction(p, chainId, { from, to: token.address, data: transferData(to, raw) });
}

/** Test network: the token's public faucet() mints test coins to `from` (needs a little test BNB for the fee). */
export async function mintTestTokens(p: Eip1193, chainId: number, from: string, token: string, onAsk?: () => void): Promise<string> {
  const { faucetData, nextFaucetAtData } = await import('./chain-calls');
  // Claimed within the hour: the transaction would fail (wallets then show no fee and a disabled button), so say so instead.
  try {
    const next = bigFromHex(await p.request({ method: 'eth_call', params: [{ to: token, data: nextFaucetAtData(from) }, 'latest'] }));
    if (next !== null && Number(next) * 1000 > Date.now()) {
      const have = await tokenBalance(p, token, from);
      throw new WalletIssue('faucet-cooldown', have === null ? undefined : rawToAmount(have, 18), Number(next) * 1000);
    }
  } catch (e) {
    if (e instanceof WalletIssue) throw e; // otherwise the wallet can't read it: just try
  }
  const fee = await feeBalance(p, from);
  if (fee !== null && fee === 0n) throw new WalletIssue('no-fee');
  onAsk?.();
  return sendTransaction(p, chainId, { from, to: token, data: faucetData() });
}

/** Ask the wallet for the transaction's result until `timeoutMs`: 'success' | 'reverted', or null (still waiting). */
export async function waitForReceipt(p: Eip1193, hash: string, timeoutMs = 60_000): Promise<'success' | 'reverted' | null> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = (await p.request({ method: 'eth_getTransactionReceipt', params: [hash] })) as { status?: unknown } | null;
      if (r && typeof r.status === 'string') return r.status === '0x1' ? 'success' : 'reverted';
    } catch {
      /* not mined yet, or the wallet is busy */
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
  return null;
}
