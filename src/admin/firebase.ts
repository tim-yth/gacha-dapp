// Google sign-in for the operator dashboard (Firebase Auth, project in shared/firebase.ts).
// Loaded with the dashboard itself (never lazily), so the sign-in button can open Google's
// window straight from the tap; Safari blocks windows opened after waiting on anything.
// Its own app name keeps the dashboard's sign-in apart from a player's sign-in on the game site.
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider, initializeAuth } from 'firebase/auth';
import { FIREBASE_CONFIG } from '../../shared/firebase';

const app = initializeApp(FIREBASE_CONFIG, 'starbox-admin');

/** Stays signed in after the browser restarts; the SDK refreshes the ID token by itself. */
export const auth = initializeAuth(app, {
  persistence: browserLocalPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
auth.languageCode = 'zh-TW';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/** A fresh ID token for the signed-in operator, or null when nobody is signed in. */
export async function idToken(): Promise<string | null> {
  const user = auth.currentUser;
  return user ? user.getIdToken() : null;
}
