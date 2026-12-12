// Who is signed in to the dashboard: Google sign-in (firebase.ts), confirmed by the server
// (GET /api/admin/me) before any page shows. The server only lets in the emails it lists.
import { useSyncExternalStore } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { adminGet, errorText, isAccessError, NOT_AN_ADMIN, onAccessDenied, TOO_MANY } from './api';
import { auth, devKey, googleProvider } from './firebase';

export type Session =
  /** Finding out whether this browser is still signed in. */
  | { phase: 'starting' }
  /** Sign-in screen; `busy` while Google's window is open. */
  | { phase: 'out'; notice: string | null; busy?: boolean }
  /** Signed in with Google, asking the server whether this account may manage the site. */
  | { phase: 'checking'; email: string }
  /** Signed in, but the server couldn't be reached to confirm it. */
  | { phase: 'offline'; email: string; notice: string }
  | { phase: 'in'; email: string };

let state: Session = { phase: 'starting' };
const listeners = new Set<() => void>();

function set(next: Session): void {
  state = next;
  listeners.forEach((fn) => fn());
}

export function useSession(): Session {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

// The old admin-key sign-in is gone: forget any key this browser still remembers.
try {
  sessionStorage.removeItem('starbox:admin-key');
  localStorage.removeItem('starbox:admin-key');
} catch {
  /* nothing stored */
}

// ---------- confirming with the server ----------

let check = 0;

async function confirm(user: User): Promise<void> {
  const mine = ++check;
  const email = user.email ?? '';
  set({ phase: 'checking', email });
  try {
    const me = await adminGet<{ who?: { email?: string } }>('/admin/me');
    if (mine === check) set({ phase: 'in', email: me.who?.email ?? email });
  } catch (e) {
    // A refused sign-in already ended the session (onAccessDenied below).
    if (mine === check && !isAccessError(e)) set({ phase: 'offline', email, notice: errorText(e) });
  }
}

/** Retry after the server couldn't be reached. */
export function retryCheck(): void {
  const user = auth.currentUser;
  if (user) void confirm(user);
  else set({ phase: 'out', notice: null });
}

onAuthStateChanged(auth, (user) => {
  if (devKey()) {
    set({ phase: 'in', email: 'dev@localhost' });
    return;
  }
  if (user) {
    void confirm(user);
    return;
  }
  check++;
  if (state.phase !== 'out') set({ phase: 'out', notice: null });
});

/** Signs out of Google here and goes back to the sign-in screen, showing `notice` there. */
export function endSession(notice: string | null = null): void {
  check++;
  set({ phase: 'out', notice });
  if (auth.currentUser) void signOut(auth).catch(() => undefined);
}

onAccessDenied((e) => {
  if (state.phase === 'out') return;
  const email = 'email' in state ? state.email : (auth.currentUser?.email ?? '');
  if (e.status === 429) endSession(TOO_MANY);
  else if (e.message === NOT_AN_ADMIN) endSession(email ? `這個 Google 帳號（${email}）沒有管理權限，請換一個帳號登入。` : NOT_AN_ADMIN);
  else endSession('登入已經過期，請重新登入。');
});

// ---------- signing in and out ----------

/** What to tell the operator when Google's window didn't sign them in (null: they closed it). */
function popupErrorText(e: unknown): string | null {
  const code = (e as { code?: string } | null)?.code ?? '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return null;
    case 'auth/popup-blocked':
      return '瀏覽器擋住了登入視窗，請允許彈出視窗後再試。';
    case 'auth/operation-not-allowed':
      return 'Google 登入還沒在 Firebase 開啟。';
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return '請用 Safari 或 Chrome 打開這個網址再登入。';
    case 'auth/network-request-failed':
      return '連不上網路，請確認網路後再試。';
    case 'auth/unauthorized-domain':
      return '這個網址還不能用 Google 登入，請改用正式的後台網址。';
    case 'auth/too-many-requests':
      return '嘗試太多次了，請稍後再試。';
    case 'auth/user-disabled':
      return '這個 Google 帳號已被停用。';
    default:
      return '沒有登入成功，請再試一次。';
  }
}

/**
 * Opens Google's sign-in window. Call it straight from the tap, with nothing awaited first:
 * Safari only allows windows opened during the tap itself.
 */
let attempt = 0;

export function signInWithGoogle(): void {
  const opening = signInWithPopup(auth, googleProvider);
  const mine = ++attempt;
  // Not locked while the window is open: closing it can take Google a few seconds to notice,
  // and tapping again simply opens a new window.
  set({ phase: 'out', notice: null, busy: true });
  opening.then(
    () => undefined, // onAuthStateChanged takes it from here
    (e: unknown) => {
      if (mine === attempt && state.phase === 'out') set({ phase: 'out', notice: popupErrorText(e) });
    },
  );
}

export function signOutNow(): void {
  endSession(null);
}

/**
 * Inside a wallet app or LINE / Facebook / Instagram (their built-in browsers), Google refuses
 * to sign anyone in; the operator has to open the address in Safari or Chrome instead.
 */
export function inAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|FB_IAB|FBIOS|Instagram|Barcelona|\bLine\/|MicroMessenger|KAKAOTALK|TikTok|musical_ly|BytedanceWebview|Twitter|Snapchat|LinkedInApp|Pinterest/i.test(ua)) return true;
  if (/MetaMask|Trust\s?Wallet|TokenPocket|imToken|OKApp|OKEx|BitKeep|Bitget|CoinbaseWallet|Phantom|Rainbow|SafePal|BinanceWallet|OneKey|MathWallet|Zerion|Uniswap/i.test(ua)) return true;
  // Android apps showing pages in their own view mark it "; wv)".
  if (/Android/i.test(ua) && /;\s*wv\)/i.test(ua)) return true;
  // On iPhone and iPad every real browser says "Safari/"; app-built-in views don't
  // (a dashboard added to the Home Screen doesn't either, and that one is fine).
  const standalone = (navigator as { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  return /iPhone|iPad|iPod/i.test(ua) && !/Safari\//.test(ua) && !standalone;
}
