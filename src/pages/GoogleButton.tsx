// 「用 Google 登入」button (home login card, account page). Loads Firebase as soon as it is shown
// so the Google window opens right from the tap. Inside wallet / social apps Google refuses to sign
// in, so there it explains how to open the site in Safari or Chrome instead.
import { useEffect, useState } from 'react';
import { showAlert, showBanner } from '../ui/feedback';
import { bumpData } from '../lib/data';
import { haptic } from '../lib/haptics';
import { googleBlockedHere, googleErrorText, GoogleSignInCancelled, preloadGoogle, signInWithGoogle } from '../lib/google';
import { t } from '../lib/i18n';

export function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

async function explainInApp(): Promise<void> {
  const v = await showAlert({
    title: t('請用 Safari 或 Chrome 打開'),
    message: t('Google 不允許在這個 App 裡登入。複製網址後，貼到 Safari 或 Chrome 打開，再用 Google 登入。'),
    actions: [
      { label: t('取消'), value: 'cancel', tone: 'cancel' },
      { label: t('複製網址'), value: 'copy', tone: 'primary' },
    ],
  });
  if (v !== 'copy') return;
  await navigator.clipboard?.writeText(location.origin + '/').catch(() => {});
  showBanner({ title: t('網址已複製'), icon: 'copy' });
}

export function useGoogleSignIn(onDone?: () => void) {
  const [busy, setBusy] = useState(false);
  const blocked = googleBlockedHere();
  useEffect(() => {
    if (!blocked) void preloadGoogle().catch(() => {});
  }, [blocked]);
  const start = () => {
    if (busy) return;
    haptic('light');
    if (blocked) {
      void explainInApp();
      return;
    }
    setBusy(true);
    // No await before this call: the Google window must open in the same tap.
    signInWithGoogle()
      .then((account) => {
        haptic('success');
        bumpData();
        showBanner({ title: t('已用 Google 登入'), subtitle: account.email ?? account.displayName, tone: 'win', icon: 'person', iconColor: 'var(--tint)' });
        onDone?.();
      })
      .catch((e) => {
        if (e instanceof GoogleSignInCancelled) return;
        haptic('error');
        showBanner({ title: googleErrorText(e), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
      })
      .finally(() => setBusy(false));
  };
  return { busy, start };
}

export function GoogleButton({ onDone, disabled }: { onDone?: () => void; disabled?: boolean }) {
  const { busy, start } = useGoogleSignIn(onDone);
  return (
    <button type="button" className="google-btn" data-press="soft" disabled={busy || disabled} onClick={start}>
      <GoogleLogo />
      <span>{busy ? t('正在用 Google 登入…') : t('用 Google 登入')}</span>
    </button>
  );
}
