// Account state for the whole app. Boot = GET /api/me; without a session it
// creates a guest (POST /api/session). When the API is unreachable the state is
// { status: 'error' } and it retries on its own (backoff, back online, tab shown).
//
// The state lives in a tiny module store so non-React code (the game kit) can
// read it and push balance updates without refetching:
//   accountStore.subscribe / accountStore.getSnapshot   (useSyncExternalStore-friendly)
//   applyBalance(n)                                      (also done automatically for
//                                                        every response that carries `balance`)
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { AccountDTO, ConfigDTO, MeResponse } from '../../shared/api-types';
import { bumpSessionEpoch, setApiHooks } from './client';
import { createSession, googleSignIn, logoutSession, verifySignIn } from './endpoints';
import { t } from '../lib/i18n';

export type AccountStatus = 'loading' | 'ready' | 'error';

export interface AccountSnapshot {
  status: AccountStatus;
  account: AccountDTO | null;
  config: ConfigDTO | null;
  /** zh-TW reason while status is 'error'. */
  error: string | null;
}

export interface AccountApi extends AccountSnapshot {
  /** Reload account + config (also the retry after an error). Never rejects. */
  refresh(): Promise<void>;
  /** Set the balance from a server response without refetching. */
  applyBalance(balance: number): void;
  /** Finish wallet sign-in: message from requestSignInMessage(), signature from the wallet. Throws ApiFailure. */
  signIn(message: string, signature: string): Promise<AccountDTO>;
  /** Sign out; a fresh guest account is booted right after. Throws ApiFailure if the server can't be reached. */
  logout(): Promise<void>;
}

// ---------- store ----------

let snapshot: AccountSnapshot = { status: 'loading', account: null, config: null, error: null };
const listeners = new Set<() => void>();

function emit(patch: Partial<AccountSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const listener of [...listeners]) listener();
}

export function applyBalance(balance: number): void {
  const account = snapshot.account;
  if (!account || !Number.isFinite(balance) || account.balance === balance) return;
  emit({ account: { ...account, balance } });
}

export const accountStore = {
  getSnapshot: (): AccountSnapshot => snapshot,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  applyBalance,
};

// ---------- boot / refresh ----------

let inflight: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = 2000;
let loadedAt = 0;

function setFromMe(me: MeResponse): void {
  if (snapshot.account && snapshot.account.id !== me.account.id) bumpSessionEpoch();
  loadedAt = Date.now();
  retryDelay = 2000;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  emit({ status: 'ready', account: me.account, config: me.config, error: null });
}

function scheduleRetry(): void {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void refresh();
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 30_000);
}

export function refresh(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    if (snapshot.status === 'error') emit({ status: 'loading', error: null });
    try {
      // POST /api/session returns the current account, or starts a guest one when there is no
      // session (asking GET /api/me first would leave a 401 in the console on every first visit).
      setFromMe(await createSession());
    } catch (e) {
      // Keep showing the last good account on a failed background refresh.
      if (snapshot.status !== 'ready') {
        emit({ status: 'error', error: e instanceof Error && e.message ? e.message : t('連線不穩，請稍後再試。') });
        scheduleRetry();
      }
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export async function signIn(message: string, signature: string): Promise<AccountDTO> {
  const me = await verifySignIn({ message, signature });
  bumpSessionEpoch();
  setFromMe(me);
  return me.account;
}

/** Finish Google sign-in with the Firebase ID token (src/lib/google.ts). Throws ApiFailure. */
export async function signInGoogle(idToken: string): Promise<AccountDTO> {
  const me = await googleSignIn({ idToken });
  bumpSessionEpoch();
  setFromMe(me);
  return me.account;
}

const logoutHooks = new Set<() => unknown>();

/** Run `fn` when the player signs out (e.g. to end a WalletConnect session). Returns an unsubscribe. */
export function onLogout(fn: () => unknown): () => void {
  logoutHooks.add(fn);
  return () => {
    logoutHooks.delete(fn);
  };
}

export async function logout(): Promise<void> {
  await logoutSession();
  for (const fn of [...logoutHooks]) {
    try {
      void Promise.resolve(fn()).catch(() => {});
    } catch {
      /* a hook must not block signing out */
    }
  }
  bumpSessionEpoch();
  emit({ status: 'loading', account: null, error: null });
  await refresh();
}

setApiHooks({
  onBalance: applyBalance,
  onNoSession: () => {
    void refresh();
  },
});

// ---------- React ----------

/** Boots the session on mount and keeps it fresh when the app comes back to the foreground. Always renders children. */
export function AccountProvider({ children }: { children?: ReactNode }) {
  useEffect(() => {
    void refresh();
    const onOnline = () => {
      if (snapshot.status === 'error') void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (snapshot.status === 'error' || Date.now() - loadedAt > 15_000) void refresh();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return <>{children}</>;
}

export function useAccount(): AccountApi {
  const s = useSyncExternalStore(accountStore.subscribe, accountStore.getSnapshot, accountStore.getSnapshot);
  return { ...s, refresh, applyBalance, signIn, logout };
}
