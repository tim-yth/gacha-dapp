// WalletConnect (loaded only when used, see wallets.ts). On a phone without the wallet in the
// browser, the wallet app opens (its WalletConnect app link) to approve and then to sign; the player
// comes back and stays signed in here. Later requests (deposits, test coins) go through the same
// session and open the app the same way. Computers without the extension get a QR Code to scan with
// the phone's wallet (walletconnect-sheet.tsx). The library keeps the session (IndexedDB) and
// restoreWalletConnect() picks it up on the next visit.
//
// @walletconnect/universal-provider is the engine underneath @walletconnect/ethereum-provider without
// its bundled QR modal (AppKit, ~280 more packages); the small adapter below is the EIP-1193 part.
import UniversalProvider from '@walletconnect/universal-provider';
import type { AccountDTO } from '../../shared/api-types';
import { accountStore, signIn } from '../api/account';
import { requestSignInMessage } from '../api/endpoints';
import { appChainId, chainOf, isPhone, KNOWN, rememberedWalletConnect, rememberWalletConnect, setWalletAppPrompt, utf8Hex, WalletIssue } from './wallets';
import type { Detected, Eip1193, Known, SignInStep } from './wallets';
import { closeWalletConnectSheet, showWalletConnectSheet, updateWalletConnectSheet } from './walletconnect-sheet';
import type { WalletConnectView } from './walletconnect-sheet';

/** Reown (WalletConnect) project; gacha-dapp.pages.dev is on its allow list. A public value. */
const PROJECT_ID = 'fa76a3db6512681f3740e35ac0d0db85';

/** Reads (balances, receipts, the test-coin timer) go to these public endpoints, not to the wallet. */
const READ_RPC: Record<number, string> = {
  56: 'https://bsc-rpc.publicnode.com',
  97: 'https://bsc-testnet-rpc.publicnode.com',
  1: 'https://ethereum-rpc.publicnode.com',
  11155111: 'https://ethereum-sepolia-rpc.publicnode.com',
  137: 'https://polygon-bor-rpc.publicnode.com',
  80002: 'https://polygon-amoy-bor-rpc.publicnode.com',
  8453: 'https://base-rpc.publicnode.com',
  84532: 'https://base-sepolia-rpc.publicnode.com',
  10: 'https://optimism-rpc.publicnode.com',
  11155420: 'https://optimism-sepolia-rpc.publicnode.com',
  42161: 'https://arbitrum-one-rpc.publicnode.com',
  421614: 'https://arbitrum-sepolia-rpc.publicnode.com',
};

/** What Voxa Bet asks the wallet for: sign in, send transfers, switch to / add the network. */
const METHODS = ['personal_sign', 'eth_sendTransaction', 'wallet_switchEthereumChain', 'wallet_addEthereumChain'];
const EVENTS = ['accountsChanged', 'chainChanged'];

/** WalletConnect reads this to open the wallet app for each request it sends (phones). */
const DEEPLINK_CHOICE = 'WALLETCONNECT_DEEPLINK_CHOICE';

type Session = NonNullable<UniversalProvider['session']>;

const log = (...args: unknown[]) => {
  if (import.meta.env.DEV) console.info('[WalletConnect]', ...args);
};

// ---------- the client ----------

let providerPromise: Promise<UniversalProvider> | null = null;
/** The wallet app of the current session. */
let current: Known | null = null;
/** The request waiting in the wallet app, to open the app right at it. */
let waiting: { id: number; topic: string } | null = null;

function provider(): Promise<UniversalProvider> {
  providerPromise ??= UniversalProvider.init({
    projectId: PROJECT_ID,
    metadata: {
      name: 'Voxa Bet',
      description: 'Voxa Bet',
      url: window.location.origin,
      icons: [`${window.location.origin}/icons/icon-192.png`],
    },
  })
    .then((up) => {
      up.on('session_delete', () => forget());
      up.client.on('session_request_sent', (e: { id: number; topic: string }) => {
        waiting = { id: e.id, topic: e.topic };
        const k = current;
        if (isPhone() && k?.wc) setWalletAppPrompt({ name: k.name, open: () => openWalletApp(k) });
      });
      return up;
    })
    .catch((e: unknown) => {
      providerPromise = null;
      throw e;
    });
  return providerPromise;
}

/** `<app link>wc?<query>` (the format WalletConnect's AppKit uses). */
function appLink(k: Known, query: string): string {
  const base = k.wc!.endsWith('/') ? k.wc! : `${k.wc}/`;
  return `${base}wc?${query}`;
}

/** The link that asks the wallet app to connect to `uri`. */
export function pairingLink(k: Known, uri: string): string {
  return appLink(k, `uri=${encodeURIComponent(uri)}`);
}

function go(link: string): void {
  log('opening', link);
  window.location.href = link;
}

/** Bring the wallet app to the front, at the waiting request when there is one. */
function openWalletApp(k: Known): void {
  if (!k.wc) return;
  go(waiting ? appLink(k, `requestId=${waiting.id}&sessionTopic=${waiting.topic}`) : k.wc);
}

/** Phones: let WalletConnect open this wallet's app for every request. */
function setCurrentWallet(k: Known | null): void {
  current = k;
  try {
    if (k?.wc && isPhone()) localStorage.setItem(DEEPLINK_CHOICE, JSON.stringify({ href: k.wc, name: k.name }));
    else localStorage.removeItem(DEEPLINK_CHOICE);
  } catch {
    /* private mode: the 打開 button still works */
  }
}

/** The session ended (disconnected here or in the wallet): forget it everywhere. */
function forget(): void {
  rememberWalletConnect(null);
  setCurrentWallet(null);
  waiting = null;
  setWalletAppPrompt(null);
}

async function dropSession(up: UniversalProvider): Promise<void> {
  try {
    if (up.session) await up.disconnect();
  } catch {
    /* already gone */
  }
  forget();
}

function chainIds(): number[] {
  const c = accountStore.getSnapshot().config;
  // Voxa Bet's network first, then the networks deposits can be sent on (the wallet is switched to the
  // chosen one), then BNB Smart Chain and Ethereum: wallets without the test network (e.g. Trust
  // Wallet) refuse a connection that offers no chain they know, but signing in works on any.
  const money = (c?.money?.networks ?? []).map((n) => n.chainId);
  const ids = [c?.network.chainId ?? appChainId(), c?.money?.chainId, ...money, 56, 1];
  return [...new Set(ids.filter((n): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0))];
}

function namespaces() {
  const ids = chainIds();
  const rpcMap: Record<string, string> = {};
  for (const id of ids) if (READ_RPC[id]) rpcMap[String(id)] = READ_RPC[id];
  return { eip155: { chains: ids.map((id) => `eip155:${id}`), methods: METHODS, events: EVENTS, rpcMap } };
}

/** Requests go to Voxa Bet's network when the wallet approved it (otherwise to the wallet's own). */
function preferAppChain(up: UniversalProvider, s: Session): void {
  const id = appChainId();
  if (s.namespaces.eip155?.accounts.some((a) => a.startsWith(`eip155:${id}:`))) up.setDefaultChain(`eip155:${id}`);
}

const LOST = /please call connect|no matching key|doesn't exist|does not exist|session.{0,20}(expired|deleted)/i;

/** EIP-1193 on top of the session: wallet methods go to the app, reads to READ_RPC. */
function eip1193(up: UniversalProvider): Eip1193 {
  return {
    async request({ method, params }) {
      try {
        const r = await up.request({ method, params });
        // WalletConnect answers eth_chainId with a number; EIP-1193 says hex.
        return method === 'eth_chainId' && typeof r === 'number' ? `0x${r.toString(16)}` : r;
      } catch (e) {
        if (LOST.test(String((e as Error | null)?.message ?? ''))) {
          forget();
          throw new WalletIssue('no-wallet');
        }
        throw e;
      } finally {
        if (METHODS.includes(method)) {
          waiting = null;
          setWalletAppPrompt(null);
        }
      }
    },
  };
}

function detected(up: UniversalProvider, k: Known | null): Detected {
  const peer = up.session?.peer.metadata;
  return {
    id: `walletconnect:${k?.id ?? 'wallet'}`,
    name: k?.name ?? peer?.name ?? 'WalletConnect',
    icon: k?.icon ?? peer?.icons?.[0] ?? '',
    known: k?.id,
    provider: eip1193(up),
  };
}

/** The WalletConnect session this browser signed in with (null when there is none any more). */
export async function restoreWalletConnect(): Promise<Detected | null> {
  const memo = rememberedWalletConnect();
  const up = await provider();
  if (!up.session) {
    if (memo) forget();
    return null;
  }
  if (current === null) {
    setCurrentWallet(KNOWN.find((k) => k.id === memo?.wallet) ?? null);
    preferAppChain(up, up.session);
  }
  return detected(up, current);
}

export async function disconnectWalletConnect(): Promise<void> {
  await dropSession(await provider());
}

// ---------- connecting (with the sheet) ----------

interface Flow {
  readonly cancelled: boolean;
  /** `p`, or a "you cancelled" error (code 4001) as soon as the player closes the sheet. */
  race<T>(p: Promise<T>): Promise<T>;
  update(patch: Partial<WalletConnectView>): void;
  end(): void;
}

let activeFlow: { cancel: () => void } | null = null;

function startFlow(k: Known, purpose: WalletConnectView['purpose']): Flow {
  activeFlow?.cancel();
  let cancelled = false;
  let stop!: (e: unknown) => void;
  const stopped = new Promise<never>((_, reject) => {
    stop = reject;
  });
  stopped.catch(() => {});
  const me = {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      stop(Object.assign(new Error('User cancelled'), { code: 4001 }));
    },
  };
  activeFlow = me;
  showWalletConnectSheet({ wallet: k, purpose, step: 'preparing', uri: null, openApp: null, phone: isPhone() }, me.cancel);
  return {
    get cancelled() {
      return cancelled;
    },
    race: (p) => Promise.race([p, stopped]),
    update: (patch) => {
      if (!cancelled && activeFlow === me) updateWalletConnectSheet(patch);
    },
    end: () => {
      if (activeFlow !== me) return;
      activeFlow = null;
      closeWalletConnectSheet();
    },
  };
}

/** A new session with wallet `k`: on phones its app opens to approve; on computers the sheet shows the QR Code. */
async function pair(up: UniversalProvider, k: Known, flow: Flow): Promise<Session> {
  const phone = isPhone() && !!k.wc;
  let opened = false;
  const onUri = (uri: string) => {
    const link = phone ? pairingLink(k, uri) : null;
    log('pairing URI', uri);
    flow.update({ step: 'approve', uri, openApp: link ? () => go(link) : null });
    // Open the app right away the first time; after that the 打開 button is there.
    if (link && !opened && !flow.cancelled) {
      opened = true;
      go(link);
    }
  };
  up.on('display_uri', onUri);
  try {
    for (;;) {
      const attempt = up.connect({ optionalNamespaces: namespaces() });
      // Approved after the player gave up: don't leave the session open.
      attempt.then(
        (s) => {
          if (flow.cancelled && s) void up.disconnect().catch(() => {});
        },
        () => {},
      );
      try {
        const s = await flow.race(attempt);
        if (!s) throw new Error('no session');
        return s;
      } catch (e) {
        // The pairing code is good for 5 minutes; then make a new one (the QR Code updates).
        if (flow.cancelled || !/expired/i.test(String((e as Error | null)?.message ?? ''))) throw e;
        flow.update({ step: 'preparing', uri: null });
      }
    }
  } finally {
    up.removeListener('display_uri', onUri);
  }
}

function accountsOf(s: Session): string[] {
  return (s.namespaces.eip155?.accounts ?? []).map((a) => a.split(':')[2]).filter(Boolean);
}

/** After approval: requests open this wallet's app (phones) and go to Voxa Bet's network. */
function connected(up: UniversalProvider, k: Known, s: Session): void {
  setCurrentWallet(k);
  preferAppChain(up, s);
}

/** Sign in with wallet `k` through WalletConnect: approve, sign the sign-in message, server check. */
export async function signInWithWalletConnect(k: Known, onStep: (s: SignInStep) => void): Promise<AccountDTO> {
  const flow = startFlow(k, 'signin');
  let up: UniversalProvider | null = null;
  let done = false;
  try {
    onStep('connecting');
    up = await flow.race(provider());
    // Every sign-in starts from a fresh connection (a guest has nothing worth keeping).
    if (up.session) await dropSession(up);
    const session = await pair(up, k, flow);
    connected(up, k, session);
    const p = eip1193(up);
    const accounts = await p.request({ method: 'eth_accounts' });
    const address = (Array.isArray(accounts) && typeof accounts[0] === 'string' ? accounts[0] : accountsOf(session)[0]) as string | undefined;
    if (!address) throw new Error('no account');
    const chainId = (await chainOf(p)) ?? appChainId();
    const { message } = await flow.race(requestSignInMessage({ address, chainId }));
    onStep('signing');
    flow.update({ step: 'sign', openApp: isPhone() && k.wc ? () => openWalletApp(k) : null });
    const signature = await flow.race(p.request({ method: 'personal_sign', params: [utf8Hex(message), address] }));
    if (typeof signature !== 'string') throw new Error('no signature');
    onStep('checking');
    flow.update({ step: 'checking', openApp: null });
    const account = await signIn(message, signature);
    rememberWalletConnect({ wallet: k.id, address });
    done = true;
    return account;
  } finally {
    flow.end();
    if (!done && up) void dropSession(up);
  }
}

/** Connect the signed-in wallet again (e.g. to deposit after it was disconnected). */
export async function connectWalletConnect(k: Known, address: string): Promise<void> {
  const flow = startFlow(k, 'connect');
  let up: UniversalProvider | null = null;
  let done = false;
  try {
    up = await flow.race(provider());
    if (up.session) await dropSession(up);
    const session = await pair(up, k, flow);
    connected(up, k, session);
    const want = address.toLowerCase();
    if (!accountsOf(session).some((a) => a.toLowerCase() === want)) throw new WalletIssue('other-account');
    rememberWalletConnect({ wallet: k.id, address });
    done = true;
  } finally {
    flow.end();
    if (!done && up) void dropSession(up);
  }
}
