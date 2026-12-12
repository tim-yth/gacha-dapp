// The WalletConnect sheet (part of the ./walletconnect chunk): which wallet, what to do in it, and
// the way back. Phones: 「打開 MetaMask」 (the app opens to approve or sign), with opening Voxa Bet
// inside the app and the download as fallbacks. Computers: a QR Code to scan with the phone's wallet,
// plus copy and download. It renders in its own React root, so any caller (login card, 連接錢包, 儲值)
// can show it without mounting anything.
import { useMemo, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { encode } from 'uqr';
import { Sheet } from '../ui/Sheet';
import { ActivityIndicator, Button } from '../ui/Button';
import { showBanner } from '../ui/feedback';
import { haptic } from '../lib/haptics';
import { t, useLocale } from '../lib/i18n';
import { openInWallet } from './wallets';
import type { Known } from './wallets';
import './money.css';

export type WalletConnectStep = 'preparing' | 'approve' | 'sign' | 'checking';

export interface WalletConnectView {
  wallet: Known;
  /** signin: 用 X 登入 · connect: connect the signed-in wallet again (to deposit). */
  purpose: 'signin' | 'connect';
  step: WalletConnectStep;
  /** The pairing link while waiting for approval (shown as the QR Code on computers). */
  uri: string | null;
  /** Phones: open the wallet app (to approve, or at the request waiting there). */
  openApp: (() => void) | null;
  phone: boolean;
}

interface State {
  open: boolean;
  view: WalletConnectView | null;
}

let state: State = { open: false, view: null };
let onCancel: (() => void) | null = null;
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const l of [...listeners]) l();
}

let mounted = false;

function mount(): void {
  if (mounted || typeof document === 'undefined') return;
  mounted = true;
  const host = document.createElement('div');
  host.setAttribute('data-walletconnect', '');
  document.body.appendChild(host);
  createRoot(host).render(<WalletConnectSheet />);
}

/** Show the sheet; `cancel` runs when the player closes it. */
export function showWalletConnectSheet(view: WalletConnectView, cancel: () => void): void {
  mount();
  onCancel = cancel;
  set({ open: true, view });
}

export function updateWalletConnectSheet(patch: Partial<WalletConnectView>): void {
  if (state.view) set({ ...state, view: { ...state.view, ...patch } });
}

export function closeWalletConnectSheet(): void {
  onCancel = null;
  if (state.open) set({ ...state, open: false });
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

const getState = () => state;

function WalletConnectSheet() {
  useLocale();
  const { open, view } = useSyncExternalStore(subscribe, getState, getState);
  if (!view) return null;
  const name = view.wallet.name;
  const close = () => {
    const cancel = onCancel;
    closeWalletConnectSheet();
    cancel?.();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      onClosed={() => {
        if (!state.open) set({ open: false, view: null });
      }}
      detents={['fit']}
      title={view.purpose === 'signin' ? t('用 {name} 登入', { name }) : t('連接 {name}', { name })}
    >
      {view.phone ? <PhoneBody view={view} /> : <ComputerBody view={view} />}
    </Sheet>
  );
}

function WalletLogo({ wallet }: { wallet: Known }) {
  return (
    <span style={{ width: 64, height: 64, borderRadius: 18, display: 'grid', placeItems: 'center', background: '#fff', boxShadow: '0 0 0 1px var(--separator)' }}>
      <img src={wallet.icon} alt="" width={44} height={44} />
    </span>
  );
}

function Waiting({ text }: { text: string }) {
  return (
    <div className="money-hero" role="status" style={{ paddingTop: 18, paddingBottom: 30 }}>
      <ActivityIndicator size={26} />
      <p className="t-subhead t-2">{text}</p>
    </div>
  );
}

/** 還沒有 X？前往下載 (and, on phones, the old way: Voxa Bet inside the wallet app). */
function Fallbacks({ wallet, inApp }: { wallet: Known; inApp: boolean }) {
  return (
    <div className="money-foot" style={{ alignItems: 'center', gap: 4, paddingBottom: 6 }}>
      {inApp && wallet.deepLink ? (
        <button
          type="button"
          className="money-link"
          data-press="dim"
          onClick={() => {
            haptic('light');
            void openInWallet(wallet, window.location.pathname);
          }}
        >
          {t('沒有反應？改在 {name} App 裡打開 Voxa Bet', { name: wallet.name })}
        </button>
      ) : null}
      <button type="button" className="money-link" data-press="dim" onClick={() => window.open(wallet.download, '_blank', 'noopener')}>
        {t('還沒有 {name}？前往下載', { name: wallet.name })}
      </button>
    </div>
  );
}

function PhoneBody({ view }: { view: WalletConnectView }) {
  const { wallet, step, openApp } = view;
  const name = wallet.name;
  if (step === 'preparing') return <Waiting text={t('正在準備…')} />;
  if (step === 'checking') return <Waiting text={t('確認中…')} />;
  const signing = step === 'sign';
  return (
    <>
      <div className="money-hero">
        <WalletLogo wallet={wallet} />
        <div className="t-title2">{signing ? t('在 {name} 裡簽名', { name }) : t('在 {name} 裡確認', { name })}</div>
        <p className="t-subhead t-2 t-pretty money-hero-text">
          {signing
            ? t('請在 {name} App 裡按「簽名」，完成後回到這裡。簽名只是確認你是錢包主人，不會花任何費用。', { name })
            : t('{name} App 會打開，請在裡面允許連接，完成後回到這裡。', { name })}
        </p>
        {openApp ? (
          <div className="money-hero-action">
            <Button size="large" full icon="arrow.up.right" onClick={openApp}>
              {t('打開 {name}', { name })}
            </Button>
          </div>
        ) : null}
      </div>
      <Fallbacks wallet={wallet} inApp={!signing} />
    </>
  );
}

function ComputerBody({ view }: { view: WalletConnectView }) {
  const { wallet, step, uri } = view;
  const name = wallet.name;
  if (step === 'checking') return <Waiting text={t('確認中…')} />;
  if (step === 'sign') {
    return (
      <div className="money-hero" style={{ paddingBottom: 26 }}>
        <WalletLogo wallet={wallet} />
        <div className="t-title2">{t('在手機上簽名')}</div>
        <p className="t-subhead t-2 t-pretty money-hero-text">{t('請在手機上的 {name} 按「簽名」。簽名只是確認你是錢包主人，不會花任何費用。', { name })}</p>
        <ActivityIndicator size={22} />
      </div>
    );
  }
  return (
    <>
      <div className="money-hero">
        <div className="t-title2">{t('用手機上的 {name} 掃描', { name })}</div>
        <div
          style={{ width: 232, height: 232, padding: 10, borderRadius: 18, background: '#fff', display: 'grid', placeItems: 'center', boxShadow: '0 0 0 1px var(--separator)', margin: '4px 0' }}
        >
          {uri ? <QrCode value={uri} label={t('連接 {name} 的 QR Code', { name })} /> : <ActivityIndicator size={26} color="#8e8e93" />}
        </div>
        <p className="t-subhead t-2 t-pretty money-hero-text">{t('打開手機上的 {name}，用裡面的掃描功能掃這個 QR Code，然後在 App 裡允許連接。', { name })}</p>
        <div className="money-hero-action">
          <Button
            tone="gray"
            icon="copy"
            disabled={!uri}
            onClick={() => {
              if (!uri) return;
              void navigator.clipboard?.writeText(uri).catch(() => {});
              showBanner({ title: t('連結已複製'), subtitle: t('貼到錢包裡也可以連接'), icon: 'copy' });
            }}
          >
            {t('複製連結')}
          </Button>
        </div>
      </div>
      <Fallbacks wallet={wallet} inApp={false} />
    </>
  );
}

/** Black-on-white QR Code drawn as one SVG path (crisp at any size). */
function QrCode({ value, label }: { value: string; label: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(value, { ecc: 'M', border: 0 });
    let d = '';
    qr.data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { size: qr.size, path: d };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" shapeRendering="crispEdges" role="img" aria-label={label}>
      <path d={path} fill="#000" />
    </svg>
  );
}
