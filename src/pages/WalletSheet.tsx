// 連接錢包 sheet: wallets announced by the browser (EIP-6963) plus common ones.
// On a phone without an injected wallet, a row opens this site inside that
// wallet's app. Signing in = connect → sign a short message → server checks it.
import { useEffect, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { List, Row, Section } from '../ui/List';
import { showAlert, showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { requestSignInMessage } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { bumpData } from '../lib/data';
import { haptic } from '../lib/haptics';

interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  isMetaMask?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isOkxWallet?: boolean;
  isBinance?: boolean;
}

interface Detected {
  id: string;
  name: string;
  icon: string;
  provider: Eip1193;
}

interface Known {
  id: string;
  name: string;
  icon: string;
  /** Opens this page inside the wallet app (phones). */
  deepLink?: (url: string) => string;
  /** Where to get the wallet (computers). */
  download: string;
}

const KNOWN: Known[] = [
  {
    id: 'metamask',
    name: 'MetaMask',
    icon: '/assets/logos/metamask.svg',
    deepLink: (url) => `https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, '')}`,
    download: 'https://metamask.io/download/',
  },
  {
    id: 'trust',
    name: 'Trust Wallet',
    icon: '/assets/logos/trustwallet.svg',
    deepLink: (url) => `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(url)}`,
    download: 'https://trustwallet.com/download',
  },
  {
    id: 'okx',
    name: 'OKX Wallet',
    icon: '/assets/logos/okx.svg',
    deepLink: (url) => `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`)}`,
    download: 'https://www.okx.com/web3',
  },
  {
    id: 'binance',
    name: 'Binance Wallet',
    icon: '/assets/logos/binance.svg',
    download: 'https://www.binance.com/web3wallet',
  },
];

declare global {
  interface Window {
    ethereum?: Eip1193 & { providers?: Eip1193[] };
  }
}

const isPhone = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

function legacyName(p: Eip1193): { id: string; name: string; icon: string } {
  if (p.isOkxWallet) return { id: 'okx', name: 'OKX Wallet', icon: '/assets/logos/okx.svg' };
  if (p.isTrust || p.isTrustWallet) return { id: 'trust', name: 'Trust Wallet', icon: '/assets/logos/trustwallet.svg' };
  if (p.isBinance) return { id: 'binance', name: 'Binance Wallet', icon: '/assets/logos/binance.svg' };
  if (p.isMetaMask) return { id: 'metamask', name: 'MetaMask', icon: '/assets/logos/metamask.svg' };
  return { id: 'browser', name: '瀏覽器錢包', icon: '' };
}

/** Wallets the browser offers right now (EIP-6963, falling back to window.ethereum). */
function useDetectedWallets(open: boolean): Detected[] {
  const [list, setList] = useState<Detected[]>([]);
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const found = new Map<string, Detected>();
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<{ info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193 }>).detail;
      if (!d?.provider || !d.info) return;
      found.set(d.info.rdns || d.info.uuid, { id: d.info.rdns || d.info.uuid, name: d.info.name, icon: d.info.icon, provider: d.provider });
      setList([...found.values()]);
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    const t = window.setTimeout(() => {
      if (found.size === 0 && window.ethereum) {
        const providers = window.ethereum.providers?.length ? window.ethereum.providers : [window.ethereum];
        for (const p of providers) {
          const n = legacyName(p);
          if (!found.has(n.id)) found.set(n.id, { ...n, provider: p });
        }
        setList([...found.values()]);
      }
    }, 350);
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      window.clearTimeout(t);
    };
  }, [open]);
  return list;
}

function utf8Hex(s: string): string {
  return '0x' + Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('');
}

function rejected(e: unknown): boolean {
  const code = (e as { code?: number } | null)?.code;
  return code === 4001 || code === -32603 && /reject|denied|cancel/i.test(String((e as Error).message));
}

type Step = 'idle' | 'connecting' | 'signing' | 'checking';

const STEP_TEXT: Record<Exclude<Step, 'idle'>, string> = {
  connecting: '請在錢包裡允許連接…',
  signing: '請在錢包裡按「簽名」…',
  checking: '確認中…',
};

export function WalletSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { signIn } = useAccount();
  const detected = useDetectedWallets(open);
  const [step, setStep] = useState<Step>('idle');
  const busy = step !== 'idle';
  const detectedIds = new Set(detected.map((d) => d.id));
  const others = KNOWN.filter((k) => !detectedIds.has(k.id) && !detected.some((d) => d.name === k.name));

  const connect = async (w: Detected) => {
    haptic('light');
    setStep('connecting');
    try {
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
      setStep('signing');
      const signature = (await w.provider.request({ method: 'personal_sign', params: [utf8Hex(message), address] })) as string;
      setStep('checking');
      const account = await signIn(message, signature);
      haptic('success');
      bumpData();
      showBanner({ title: '錢包已連接', subtitle: account.displayName, tone: 'win', icon: 'wallet', iconColor: 'var(--tint)' });
      onClose();
    } catch (e) {
      haptic('error');
      const msg = rejected(e) ? '你取消了這次連接。' : e instanceof ApiFailure ? e.message : '沒有連上錢包，請再試一次。';
      showBanner({ title: msg, tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    } finally {
      setStep('idle');
    }
  };

  const openKnown = async (k: Known) => {
    haptic('light');
    const url = location.origin + location.pathname;
    if (isPhone() && k.deepLink) {
      location.href = k.deepLink(url);
      return;
    }
    if (isPhone()) {
      const copy = await showAlert({
        title: `在 ${k.name} 裡開啟`,
        message: `打開 ${k.name}，在它的瀏覽器貼上這個網址：${url}`,
        actions: [
          { label: '好', value: false, tone: 'cancel' },
          { label: '複製網址', value: true, tone: 'primary' },
        ],
      });
      if (copy) {
        await navigator.clipboard?.writeText(url).catch(() => {});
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
  };

  return (
    <Sheet open={open} onClose={onClose} detents={['fit', 'large']} title="連接錢包" dismissible={!busy}>
      <div style={{ padding: '2px 24px 14px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
        <span style={{ width: 60, height: 60, borderRadius: 17, display: 'grid', placeItems: 'center', background: 'var(--tint)', color: '#fff' }}>
          <Icon name="wallet" size={32} weight={1.8} />
        </span>
        <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 310 }}>
          用錢包登入，餘額和收藏會跟著錢包走。登入時會請你簽名，只用來確認你是錢包主人，不會產生任何費用。
        </p>
      </div>

      <List>
        {detected.length > 0 ? (
          <Section header="這個瀏覽器上的錢包">
            {detected.map((w) => (
              <Row
                key={w.id}
                leading={w.icon ? <img src={w.icon} alt="" width={30} height={30} style={{ borderRadius: 8 }} /> : <Icon name="wallet" size={24} />}
                title={w.name}
                chevron={!busy}
                disabled={busy}
                onClick={() => void connect(w)}
              />
            ))}
          </Section>
        ) : null}

        {others.length > 0 ? (
          <Section
            header={detected.length > 0 ? '其他錢包' : '選擇錢包'}
            footer={isPhone() ? '點選後會用錢包 App 打開星匣，在裡面再按一次「連接錢包」。' : undefined}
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
            {STEP_TEXT[step as Exclude<Step, 'idle'>]}
          </Button>
        </div>
      ) : null}
    </Sheet>
  );
}
