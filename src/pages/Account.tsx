// 帳戶 (Settings style): who you are, wallet, assets, record, preferences,
// fairness and help. Every preference applies live.
import { useState } from 'react';
import { Page } from '../app/Page';
import { Avatar } from '../app/Avatar';
import { push } from '../app/nav';
import { Badge } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { Segmented, Switch } from '../ui/controls';
import { showAlert, showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { setSetting, useSettings } from '../lib/settings';
import type { GlassPref, ThemePref } from '../lib/settings';
import { bumpData } from '../lib/data';
import { fmtMoney, fmtPct, fmtSigned } from '../lib/format';
import { haptic } from '../lib/haptics';
import { DepositSheet } from './DepositSheet';
import { WithdrawSheet } from './WithdrawSheet';
import { WalletSheet } from './WalletSheet';
import { ConnectionError } from './parts';
import './account.css';

const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'auto', label: '自動' },
  { value: 'light', label: '淺色' },
  { value: 'dark', label: '深色' },
];

const GLASS_OPTIONS: { value: GlassPref; label: string }[] = [
  { value: 'clear', label: '清透' },
  { value: 'default', label: '預設' },
  { value: 'tinted', label: '霧面' },
];

function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export default function Account() {
  const { status, account, config, error, logout } = useAccount();
  const settings = useSettings();
  const [wallet, setWallet] = useState(false);
  const [deposit, setDeposit] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const testnet = config?.mode !== 'mainnet';
  const money = config?.money ?? null;
  const stats = account?.stats;
  const winRate = stats && stats.plays > 0 ? (stats.wins / stats.plays) * 100 : 0;

  const copyAddress = async () => {
    if (!account?.address) return;
    await navigator.clipboard?.writeText(account.address).catch(() => {});
    haptic('light');
    showBanner({ title: '地址已複製', subtitle: shortAddress(account.address), icon: 'copy' });
  };

  const signOut = async () => {
    const ok = await showAlert({
      title: '中斷錢包連接？',
      message: '這台裝置會換回訪客身分。錢包裡的餘額和收藏都還在，之後連接同一個錢包就回來了。',
      actions: [
        { label: '取消', value: false, tone: 'cancel' },
        { label: '中斷連接', value: true, tone: 'destructive' },
      ],
    });
    if (!ok) return;
    await logout().catch(() => {});
    bumpData();
    showBanner({ title: '已換回訪客身分', icon: 'person' });
  };

  const withdraw = () => {
    if (money) {
      setWithdrawOpen(true);
      return;
    }
    void showAlert({
      title: '目前不能提領',
      message: testnet ? '現在是測試版本，餘額是測試額度，只能用來試玩。' : '提領功能正式上線後開放。',
      actions: [{ label: '好', value: true, tone: 'primary' }],
    });
  };

  return (
    <Page title="帳戶">
      {status === 'error' && !account ? <ConnectionError message={error} /> : null}

      <div className="acct-head">
        <Avatar seed={account?.id} size={76} />
        <div className="t-title2" style={{ marginTop: 10 }}>
          {account?.displayName ?? '　'}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
          <Badge color={account?.kind === 'wallet' ? 'var(--tint)' : 'var(--sys-gray)'} variant="tinted">
            {account?.kind === 'wallet' ? '錢包帳號' : '訪客'}
          </Badge>
          {testnet ? <Badge color="var(--sys-orange)" variant="tinted">測試網</Badge> : null}
        </div>
      </div>

      <List>
        <Section
          header="錢包"
          footer={account?.kind === 'wallet' ? undefined : '訪客的進度只存在這台裝置。連接錢包後，換手機也能接著玩。'}
        >
          {account?.kind === 'wallet' && account.address ? (
            <>
              <Row icon="wallet" iconColor="var(--tint)" title="已連接" detail={shortAddress(account.address)} trailing={null} onClick={() => void copyAddress()} ariaLabel="複製錢包地址" />
              <Row icon="logout" iconColor="var(--sys-red)" title="中斷連接" tone="destructive" onClick={() => void signOut()} />
            </>
          ) : (
            <Row icon="wallet" iconColor="var(--tint)" title="連接錢包" tone="tint" chevron onClick={() => setWallet(true)} />
          )}
        </Section>

        <Section header="資產" footer={testnet ? (money ? '測試網的錢沒有實際價值，只能用來試玩。' : '測試網的額度只能試玩，不能提領。') : undefined}>
          <Row icon="banknote" iconColor="var(--sys-green)" title="餘額" detail={account ? `${fmtMoney(account.balance)} USDT` : '—'} />
          <Row icon="plus.circle" iconColor="var(--sys-blue)" title="儲值" chevron onClick={() => setDeposit(true)} />
          {money ? (
            <Row icon="arrow.up.circle" iconColor="var(--sys-orange)" title="提領" chevron onClick={withdraw} />
          ) : (
            <Row icon="arrow.up.circle" iconColor="var(--sys-gray)" title="提領" detail={testnet ? '不可用' : '即將開放'} onClick={withdraw} />
          )}
          <Row icon="list.bullet" iconColor="var(--sys-indigo)" title="餘額明細" chevron onClick={() => push('/account/ledger')} />
        </Section>

        {stats ? (
          <Section header="戰績">
            <Row title="已玩局數" detail={<span className="t-num">{stats.plays}</span>} />
            <Row title="勝率" detail={<span className="t-num">{stats.plays > 0 ? `${fmtPct(winRate)}（${stats.wins} 勝）` : '—'}</span>} />
            <Row title="總投入" detail={<span className="t-num">{fmtMoney(stats.wagered)} USDT</span>} />
            <Row title="總回購" detail={<span className="t-num">{fmtMoney(stats.returned)} USDT</span>} />
            <Row
              title="淨盈虧"
              detail={
                <span className="t-num" style={{ color: stats.net > 0 ? 'var(--win)' : stats.net < 0 ? 'var(--loss)' : undefined, fontWeight: 600 }}>
                  {fmtSigned(stats.net)} USDT
                </span>
              }
            />
            <Row
              title="待賣回"
              detail={<span className="t-num">{stats.pendingCount > 0 ? `${stats.pendingCount} 張 · ${fmtMoney(stats.pending)} USDT` : '沒有'}</span>}
              chevron={stats.pendingCount > 0}
              onClick={stats.pendingCount > 0 ? () => push('/collection') : undefined}
            />
          </Section>
        ) : null}

        <Section header="外觀">
          <div className="acct-seg">
            <Segmented value={settings.theme} onChange={(v) => setSetting('theme', v)} options={THEME_OPTIONS} label="外觀" />
          </div>
          <div className="acct-seg">
            <div className="t-footnote t-2" style={{ marginBottom: 8 }}>玻璃效果</div>
            <Segmented value={settings.glass} onChange={(v) => setSetting('glass', v)} options={GLASS_OPTIONS} label="玻璃效果" />
          </div>
        </Section>

        <Section header="遊戲" footer="快速開卡會略過開卡動畫，只顯示結果。開卡後自動賣回會在每局結束時直接把卡賣回餘額。">
          <Row icon="speaker.wave" iconColor="var(--sys-pink)" title="音效" trailing={<Switch checked={settings.sound} onChange={(v) => setSetting('sound', v)} label="音效" />} />
          <Row icon="haptics" iconColor="var(--sys-purple)" title="觸感回饋" trailing={<Switch checked={settings.haptics} onChange={(v) => setSetting('haptics', v)} label="觸感回饋" />} />
          <Row icon="slowmo" iconColor="var(--sys-teal)" title="減少動態" trailing={<Switch checked={settings.reduceMotion} onChange={(v) => setSetting('reduceMotion', v)} label="減少動態" />} />
          <Row icon="bolt" iconColor="var(--sys-orange)" title="快速開卡" trailing={<Switch checked={settings.quickReveal} onChange={(v) => setSetting('quickReveal', v)} label="快速開卡" />} />
          <Row icon="arrow.uturn.left" iconColor="var(--sys-green)" title="開卡後自動賣回" trailing={<Switch checked={settings.autoSell} onChange={(v) => setSetting('autoSell', v)} label="開卡後自動賣回" />} />
        </Section>

        <Section>
          <Row icon="checkmark.shield" iconColor="var(--sys-green)" title="公平驗證" chevron onClick={() => push('/fairness')} />
          <Row icon="questionmark.circle" iconColor="var(--sys-blue)" title="玩法說明" chevron onClick={() => push('/help')} />
        </Section>

        <Section header="關於" footer="星匣 StarBox · 每一局都會開出一張收藏卡。">
          <Row title="網路" detail={config?.network.name ?? '—'} />
          <Row title="版本" detail="2.0" />
        </Section>
      </List>

      <WalletSheet open={wallet} onClose={() => setWallet(false)} />
      <DepositSheet open={deposit} onClose={() => setDeposit(false)} />
      <WithdrawSheet open={withdrawOpen} onClose={() => setWithdrawOpen(false)} />
    </Page>
  );
}
