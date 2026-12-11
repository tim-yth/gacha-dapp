// Wallet sign-in shared by the 連接錢包 sheet and the home page login card:
// the wallets we know, the ones this browser offers (EIP-6963), opening StarBox
// inside a wallet app on phones, and the connect → sign → server check flow.
import { useEffect, useState } from 'react';
import type { AccountDTO } from '../../shared/api-types';
import { showAlert, showBanner } from '../ui/feedback';
import { signIn } from '../api/account';
import { requestSignInMessage } from '../api/endpoints';
import { ApiFailure } from '../api/client';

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
    download: 'https://metamask.io/download/',
  },
  {
    id: 'trust',
    name: 'Trust Wallet',
    short: 'Trust',
    icon: '/assets/logos/trustwallet.svg',
    rdns: ['com.trustwallet.app'],
    deepLink: (url) => `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(url)}`,
    download: 'https://trustwallet.com/download',
  },
  {
    id: 'okx',
    name: 'OKX Wallet',
    short: 'OKX',
    icon: '/assets/logos/okx.svg',
    rdns: ['com.okex.wallet'],
    deepLink: (url) => `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`)}`,
    download: 'https://www.okx.com/web3',
  },
  {
    id: 'coinbase',
    name: 'Coinbase Wallet',
    short: 'Coinbase',
    icon: '/assets/logos/coinbase.svg',
    rdns: ['com.coinbase.wallet'],
    deepLink: (url) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}`,
    download: 'https://www.coinbase.com/wallet/downloads',
  },
  {
    id: 'bitget',
    name: 'Bitget Wallet',
    short: 'Bitget',
    icon: '/assets/logos/bitget.svg',
    rdns: ['com.bitget.web3'],
    deepLink: (url) => `https://bkcode.vip?action=dapp&url=${encodeURIComponent(url)}`,
    download: 'https://web3.bitget.com/en/wallet-download',
  },
  {
    id: 'binance',
    name: 'Binance Wallet',
    short: 'Binance',
    icon: '/assets/logos/binance.svg',
    rdns: ['com.binance.wallet'],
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

export const isPhone = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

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
  return { id: 'browser', name: '瀏覽器錢包', icon: '' };
}

/** Wallets the browser offers right now (EIP-6963, falling back to window.ethereum). */
export function useDetectedWallets(enabled: boolean): Detected[] {
  const [list, setList] = useState<Detected[]>([]);
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const found = new Map<string, Detected>();
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<{ info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193 }>).detail;
      if (!d?.provider || !d.info) return;
      const id = d.info.rdns || d.info.uuid;
      found.set(id, { id, name: d.info.name, icon: d.info.icon, provider: d.provider, known: knownIdOf(d.info.rdns, d.info.name) });
      setList([...found.values()]);
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    const t = window.setTimeout(() => {
      if (found.size > 0) return;
      const providers = window.ethereum ? (window.ethereum.providers?.length ? window.ethereum.providers : [window.ethereum]) : [];
      for (const p of providers) {
        const n = injectedName(p);
        if (!found.has(n.id)) found.set(n.id, { ...n, provider: p });
      }
      const bn = window.binancew3w?.ethereum;
      if (bn && !found.has('binance')) found.set('binance', { id: 'binance', name: 'Binance Wallet', icon: '/assets/logos/binance.svg', known: 'binance', provider: bn });
      setList([...found.values()]);
    }, 350);
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      window.clearTimeout(t);
    };
  }, [enabled]);
  return list;
}

function utf8Hex(s: string): string {
  return '0x' + Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('');
}

function rejected(e: unknown): boolean {
  const code = (e as { code?: number } | null)?.code;
  return code === 4001 || (code === -32603 && /reject|denied|cancel/i.test(String((e as Error).message)));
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
  let chainId = 97;
  try {
    const hex = (await w.provider.request({ method: 'eth_chainId' })) as string;
    const n = Number.parseInt(hex, 16);
    if (Number.isSafeInteger(n) && n > 0) chainId = n;
  } catch {
    /* keep the default */
  }
  const { message } = await requestSignInMessage({ address, chainId });
  onStep('signing');
  const signature = (await w.provider.request({ method: 'personal_sign', params: [utf8Hex(message), address] })) as string;
  onStep('checking');
  return signIn(message, signature);
}

export function signInErrorText(e: unknown): string {
  return rejected(e) ? '你取消了這次連接。' : e instanceof ApiFailure ? e.message : '沒有連上錢包，請再試一次。';
}

// ---------- opening StarBox inside a wallet app ----------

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

/** Phones: open StarBox at `path` inside the wallet app, which then asks to sign in. Computers: offer the download. */
export async function openInWallet(k: Known, path = window.location.pathname): Promise<void> {
  const url = `${window.location.origin}${path}?${LOGIN_PARAM}=${k.id}`;
  if (isPhone() && k.deepLink) {
    window.location.href = k.deepLink(url);
    return;
  }
  if (isPhone()) {
    const plain = window.location.origin + path;
    const copy = await showAlert({
      title: `在 ${k.name} 裡開啟`,
      message: `打開 ${k.name}，在它的瀏覽器貼上這個網址：${plain}`,
      actions: [
        { label: '好', value: false, tone: 'cancel' },
        { label: '複製網址', value: true, tone: 'primary' },
      ],
    });
    if (copy) {
      await navigator.clipboard?.writeText(plain).catch(() => {});
      showBanner({ title: '網址已複製', icon: 'copy' });
    }
    return;
  }
  const go = await showAlert({
    title: `沒有找到 ${k.name}`,
    message: `請先在這個瀏覽器安裝 ${k.name}，裝好後重新整理這一頁。`,
    actions: [
      { label: '取消', value: false, tone: 'cancel' },
      { label: '前往下載', value: true, tone: 'primary' },
    ],
  });
  if (go) window.open(k.download, '_blank', 'noopener');
}
