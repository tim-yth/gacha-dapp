// Home page login card for guests: 用 Google 登入, or tap a wallet's logo to sign in with it (all six logos stay visible).
// If the wallet is in this browser it connects right away. Otherwise WalletConnect: on a phone the
// wallet app opens to approve and sign, then the player comes back here signed in; on a computer a
// QR Code is scanned with the phone's wallet. Coinbase opens its own connect window (Smart Wallet with
// a passkey, or the Coinbase Wallet app); if that can't load, phones open Voxa Bet inside the Coinbase app.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/icons';
import { showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { bumpData } from '../lib/data';
import { haptic } from '../lib/haptics';
import {
  canUseWalletConnect, isPhone, KNOWN, openInWallet, preloadCoinbase, signInErrorText, signInWithCoinbase, signInWithWallet, signInWithWalletConnect, STEP_TEXT,
  takeLoginRequest, useDetectedWallets, usesCoinbaseWindow,
} from './wallets';
import type { AccountDTO } from '../../shared/api-types';
import type { Detected, Known, SignInStep } from './wallets';
import { t } from '../lib/i18n';
import { GoogleButton } from './GoogleButton';

interface Tile {
  key: string;
  name: string;
  icon: string;
  detected?: Detected;
  known?: Known;
}

export function LoginCard() {
  const { status, account } = useAccount();
  const guest = status === 'ready' && account?.kind === 'guest';
  const detected = useDetectedWallets(guest);
  const [step, setStep] = useState<SignInStep | null>(null);
  const busy = useRef(false);
  const [request] = useState(takeLoginRequest);
  const requestDone = useRef(false);

  const tiles: Tile[] = [
    ...KNOWN.map((k) => ({ key: k.id, name: k.short, icon: k.icon, known: k, detected: detected.find((d) => d.known === k.id) })),
    ...detected.filter((d) => !d.known).map((d) => ({ key: d.id, name: d.name, icon: d.icon, detected: d })),
  ];

  const login = async (signInWith: () => Promise<AccountDTO | null>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const signedIn = await signInWith();
      if (!signedIn) return; // went on inside the wallet app
      haptic('success');
      bumpData();
      showBanner({ title: t('錢包已連接'), subtitle: signedIn.displayName, tone: 'win', icon: 'wallet', iconColor: 'var(--tint)' });
    } catch (e) {
      haptic('error');
      showBanner({ title: signInErrorText(e), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    } finally {
      busy.current = false;
      setStep(null);
    }
  };

  const tap = (tile: Tile) => {
    haptic('light');
    const { detected: d, known: k } = tile;
    if (d) void login(() => signInWithWallet(d, setStep));
    else if (k && usesCoinbaseWindow(k)) void login(() => signInWithCoinbase(k, setStep, '/'));
    else if (k && canUseWalletConnect(k)) void login(() => signInWithWalletConnect(k, setStep));
    else if (k) void openInWallet(k, '/');
  };

  // Coinbase's window must open straight from the tap: have its library ready while the card shows.
  const coinbaseHere = detected.some((d) => d.known === 'coinbase');
  useEffect(() => {
    if (guest && !coinbaseHere) preloadCoinbase();
  }, [guest, coinbaseHere]);

  // Opened from our link inside a wallet app (?login=<id>): ask to sign in right away.
  useEffect(() => {
    if (!request || requestDone.current || !guest || detected.length === 0) return;
    requestDone.current = true;
    const w = detected.find((d) => d.known === request) ?? detected[0];
    void login(() => signInWithWallet(w, setStep));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, guest, detected]);

  if (!guest) return null;
  return (
    <div className="pg-section">
      <section className="login-card" aria-label={t('登入')}>
        <div className="login-head">
          <span className="login-icon">
            <Icon name="person" size={22} weight={2} />
          </span>
          <div className="login-text">
            <div className="t-headline">{t('登入 Voxa Bet')}</div>
            <div className="t-footnote t-2" role="status">
              {step ? t(STEP_TEXT[step]) : t('登入後換手機也能接著玩。')}
            </div>
          </div>
        </div>
        <GoogleButton disabled={step !== null} />
        <div className="login-or">{t('或用錢包登入，不會花任何費用')}</div>
        <div className="login-wallets" role="list">
          {tiles.map((tile) => (
            <button key={tile.key} type="button" role="listitem" className="login-wallet" data-press="soft" disabled={step !== null} onClick={() => tap(tile)}>
              <span className="login-logo">{tile.icon ? <img src={tile.icon} alt="" width={36} height={36} /> : <Icon name="wallet" size={26} />}</span>
              <span className="login-name">{tile.name}</span>
            </button>
          ))}
        </div>
        {!detected.length ? (
          <div className="login-foot t-caption1 t-2">
            {isPhone() ? t('點了會打開錢包 App，確認後回到這裡就登入了。') : t('沒有裝錢包擴充功能也沒關係，點了會顯示 QR Code，用手機上的錢包掃描登入。')}
          </div>
        ) : null}
      </section>
    </div>
  );
}
