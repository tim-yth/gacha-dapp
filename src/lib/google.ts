// Google sign-in for players: Firebase Auth popup → ID token → POST /api/auth/google (the server
// checks it and switches the session to the Google account's own account). Firebase is loaded
// only when a sign-in option is on screen (preloadGoogle), so the popup can open straight from
// the tap — Safari blocks popups opened after waiting for a download. Firebase keeps nothing:
// the site's own session cookie is the sign-in.
import type { Auth } from 'firebase/auth';
import type { AccountDTO } from '../../shared/api-types';
import { FIREBASE_CONFIG } from '../../shared/firebase';
import { signInGoogle } from '../api/account';
import { ApiFailure } from '../api/client';
import { t } from './i18n';

type AuthMod = typeof import('firebase/auth');

let loading: Promise<{ auth: Auth; mod: AuthMod }> | null = null;
let loaded: { auth: Auth; mod: AuthMod } | null = null;

/** Start loading Firebase (call when a Google button is shown). */
export function preloadGoogle(): Promise<{ auth: Auth; mod: AuthMod }> {
  loading ??= (async () => {
    const [{ initializeApp, getApps }, mod] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const app = getApps()[0] ?? initializeApp(FIREBASE_CONFIG);
    const auth = mod.initializeAuth(app, { persistence: mod.inMemoryPersistence, popupRedirectResolver: mod.browserPopupRedirectResolver });
    loaded = { auth, mod };
    return loaded;
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** In-app browsers (wallet apps, LINE, Facebook, Instagram…) where Google refuses to sign in. */
export function googleBlockedHere(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /OKApp|OKEx|MetaMaskMobile|Trust|BitKeep|Bitget|CoinbaseWallet|TokenPocket|imToken|Binance|\bLine\/|FBAN|FBAV|Instagram|MicroMessenger|Telegram/i.test(navigator.userAgent);
}

export class GoogleSignInCancelled extends Error {}

/** Call directly from the tap. Resolves with the signed-in account. */
export async function signInWithGoogle(): Promise<AccountDTO> {
  // Open the popup in the same turn as the tap when Firebase is already here.
  const { auth, mod } = loaded ?? (await preloadGoogle());
  const provider = new mod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  let idToken: string;
  try {
    const cred = await mod.signInWithPopup(auth, provider);
    idToken = await cred.user.getIdToken();
  } catch (e) {
    const code = (e as { code?: string } | null)?.code ?? '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || code === 'auth/user-cancelled') throw new GoogleSignInCancelled();
    throw e;
  }
  void mod.signOut(auth).catch(() => {});
  return signInGoogle(idToken);
}

/** What to tell the player when Google sign-in didn't work. */
export function googleErrorText(e: unknown): string {
  if (e instanceof ApiFailure) return e.message;
  const code = (e as { code?: string } | null)?.code ?? '';
  if (code === 'auth/popup-blocked') return t('瀏覽器擋住了登入視窗，請再點一次');
  if (code === 'auth/network-request-failed') return t('連線不穩，請稍後再試。');
  if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') return t('Google 登入暫時無法使用');
  if (code === 'auth/unauthorized-domain') return t('Google 登入暫時無法使用');
  return t('Google 登入沒有完成，請再試一次');
}
