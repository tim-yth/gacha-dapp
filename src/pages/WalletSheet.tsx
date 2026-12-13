// 連接錢包 sheet: wallets announced by the browser (EIP-6963) plus common ones.
// A wallet that isn't in this browser connects through WalletConnect (phones: its app opens to
// approve and sign, then back here; computers: a QR Code for the phone's wallet); Coinbase opens its own
// connect window (Smart Wallet with a passkey, or the Coinbase Wallet app); one without a WalletConnect
// link opens this site inside its app instead. Signing in = connect → sign a short
// message → server checks it (src/pages/wallets.ts).
import { useEffect, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { List, Row, Section } from '../ui/List';
import { showBanner } from '../ui/feedback';
import { bumpData } from '../lib/data';
import { haptic } from '../lib/haptics';
import {
  canUseWalletConnect, isPhone, KNOWN, openInWallet, preloadCoinbase, signInErrorText, signInWithCoinbase, signInWithWallet, signInWithWalletConnect, STEP_TEXT,
  useDetectedWallets, usesCoinbaseWindow,
} from './wallets';
import type { Known, SignInStep } from './wallets';
import type { AccountDTO } from '../../shared/api-types';
import { t } from '../lib/i18n';

export function WalletSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const detected = useDetectedWallets(open);
  const [step, setStep] = useState<SignInStep | null>(null);
  const busy = step !== null;
  const others = KNOWN.filter((k) => !detected.some((d) => d.known === k.id));
  const coinbaseHere = detected.some((d) => d.known === 'coinbase');

  // Coinbase's window must open straight from the tap: have its library ready while the sheet is open.
  useEffect(() => {
    if (open && !coinbaseHere) preloadCoinbase();
  }, [open, coinbaseHere]);

  const connect = async (signInWith: () => Promise<AccountDTO | null>) => {
    haptic('light');
    try {
      const account = await signInWith();
      if (!account) return; // went on inside the wallet app
      haptic('success');
      bumpData();
      showBanner({ title: t('錢包已連接'), subtitle: account.displayName, tone: 'win', icon: 'wallet', iconColor: 'var(--tint)' });
      onClose();
    } catch (e) {
      haptic('error');
      showBanner({ title: signInErrorText(e), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    } finally {
      setStep(null);
    }
  };

  const openKnown = (k: Known) => {
    if (usesCoinbaseWindow(k)) {
      void connect(() => signInWithCoinbase(k, setStep));
      return;
    }
    if (canUseWalletConnect(k)) {
      void connect(() => signInWithWalletConnect(k, setStep));
      return;
    }
    haptic('light');
    void openInWallet(k);
  };

  return (
    <Sheet open={open} onClose={onClose} detents={['fit', 'large']} title={t('連接錢包')} dismissible={!busy}>
      <div style={{ padding: '2px 24px 14px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
        <span style={{ width: 60, height: 60, borderRadius: 17, display: 'grid', placeItems: 'center', background: 'var(--tint)', color: '#fff' }}>
          <Icon name="wallet" size={32} weight={1.8} />
        </span>
        <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 310 }}>
          {t('用錢包登入，餘額和收藏會跟著錢包走。登入時會請你簽名，只用來確認你是錢包主人，不會產生任何費用。')}
        </p>
      </div>

      <List>
        {detected.length > 0 ? (
          <Section header={t('這個瀏覽器上的錢包')}>
            {detected.map((w) => (
              <Row
                key={w.id}
                leading={w.icon ? <img src={w.icon} alt="" width={30} height={30} style={{ borderRadius: 8 }} /> : <Icon name="wallet" size={24} />}
                title={w.name}
                chevron={!busy}
                disabled={busy}
                onClick={() => void connect(() => signInWithWallet(w, setStep))}
              />
            ))}
          </Section>
        ) : null}

        {others.length > 0 ? (
          <Section
            header={detected.length > 0 ? t('其他錢包') : t('選擇錢包')}
            footer={isPhone() ? t('點選後會打開錢包 App，確認後回到這裡就登入了。') : t('點選後會顯示 QR Code，用手機上的錢包掃描登入。')}
          >
            {others.map((k) => (
              <Row
                key={k.id}
                leading={<img src={k.icon} alt="" width={30} height={30} style={{ borderRadius: 8, background: '#fff' }} />}
                title={k.name}
                chevron={!busy}
                disabled={busy}
                onClick={() => void openKnown(k)}
              />
            ))}
          </Section>
        ) : null}
      </List>

      {busy ? (
        <div style={{ padding: '6px 24px 18px', display: 'flex', justifyContent: 'center' }}>
          <Button tone="gray" loading disabled>
            {step ? t(STEP_TEXT[step]) : null}
          </Button>
        </div>
      ) : null}
    </Sheet>
  );
}
