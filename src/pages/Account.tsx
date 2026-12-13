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
import { refresh as refreshAccount, useAccount } from '../api/account';
import { setSetting, useSettings } from '../lib/settings';
import type { GlassPref, ThemePref } from '../lib/settings';
import { bumpData } from '../lib/data';
import { fmtDateTime, fmtMoney, fmtPct, fmtSigned } from '../lib/format';
import { LIMITS_PATH } from '../lib/responsible';
import { haptic } from '../lib/haptics';
import { DepositSheet } from './DepositSheet';
import { WithdrawSheet } from './WithdrawSheet';
import { WalletSheet } from './WalletSheet';
import { GoogleLogo, useGoogleSignIn } from './GoogleButton';
import { ConnectionError } from './parts';
import './account.css';
import { LOCALES, setLocale, t, tc, tn, useLocale } from '../lib/i18n';
import type { Locale } from '../lib/i18n';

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

// Each language is listed in its own language, so it can be found from any of them.
const LOCALE_OPTIONS = LOCALES.map((l) => ({ value: l.id, label: l.label }));

function changeLocale(l: Locale) {
  void setLocale(l).then(() => {
    document.title = t('Voxa Bet');
    // Names and labels that come from the server (guest name, network) follow the language too.
    void refreshAccount();
    bumpData();
  });
}

function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export default function Account() {
  const { status, account, config, error, logout } = useAccount();
  const settings = useSettings();
  const locale = useLocale();
  const [wallet, setWallet] = useState(false);
  const [deposit, setDeposit] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const google = useGoogleSignIn();
  const kind = account?.kind;
  const testnet = config?.mode !== 'mainnet';
  const money = config?.money ?? null;
  const stats = account?.stats;
  const winRate = stats && stats.plays > 0 ? (stats.wins / stats.plays) * 100 : 0;

  const copyAddress = async () => {
    if (!account?.address) return;
    await navigator.clipboard?.writeText(account.address).catch(() => {});
    haptic('light');
    showBanner({ title: t('地址已複製'), subtitle: shortAddress(account.address), icon: 'copy' });
  };

  const signOut = async () => {
    const ok = await showAlert(
      kind === 'google'
        ? {
            title: t('登出 Google 帳號？'),
            message: t('這台裝置會換回訪客身分。帳號的餘額和收藏都還在，之後用同一個 Google 帳號登入就回來了。'),
            actions: [
              { label: t('取消'), value: false, tone: 'cancel' },
              { label: t('登出'), value: true, tone: 'destructive' },
            ],
          }
        : {
            title: t('中斷錢包連接？'),
            message: t('這台裝置會換回訪客身分。錢包裡的餘額和收藏都還在，之後連接同一個錢包就回來了。'),
            actions: [
              { label: t('取消'), value: false, tone: 'cancel' },
              { label: t('中斷連接'), value: true, tone: 'destructive' },
            ],
          },
    );
    if (!ok) return;
    await logout().catch(() => {});
    bumpData();
    showBanner({ title: t('已換回訪客身分'), icon: 'person' });
  };

  const withdraw = () => {
    if (money) {
      setWithdrawOpen(true);
      return;
    }
    void showAlert({
      title: t('目前不能提領'),
      message: testnet ? t('現在是測試版本，餘額是測試額度，只能用來試玩。') : t('提領功能正式上線後開放。'),
      actions: [{ label: t('好'), value: true, tone: 'primary' }],
    });
  };

  return (
    <Page title={t('帳戶')} width="reading">
      {status === 'error' && !account ? <ConnectionError message={error} /> : null}

      <div className="acct-head">
        <Avatar seed={account?.id} size={76} />
        <div className="t-title2" style={{ marginTop: 10 }}>
          {account?.displayName ?? '\u3000'}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
          <Badge color={kind === 'wallet' || kind === 'google' ? 'var(--tint)' : 'var(--sys-gray)'} variant="tinted">
            {kind === 'wallet' ? t('錢包帳號') : kind === 'google' ? t('Google 帳號') : t('訪客')}
          </Badge>
          {testnet ? <Badge color="var(--sys-orange)" variant="tinted">{t('測試網')}</Badge> : null}
        </div>
      </div>

      <List>
        {kind === 'google' ? (
          <Section header={t('登入')} footer={money ? t('Google 帳號也能儲值和提領：儲值有你自己的專屬地址，提領可以轉到你新增的地址。') : undefined}>
            <Row leading={<GoogleLogo size={22} />} leadingSize={30} title={t('Google 帳號')} detail={account?.email ?? undefined} />
            <Row icon="logout" iconColor="var(--sys-red)" title={t('登出')} tone="destructive" onClick={() => void signOut()} />
          </Section>
        ) : (
          <Section
            header={kind === 'wallet' ? t('錢包') : t('登入')}
            footer={kind === 'wallet' ? undefined : t('訪客的進度只存在這台裝置。登入後，換手機也能接著玩。')}
          >
            {kind === 'wallet' && account?.address ? (
              <>
                <Row icon="wallet" iconColor="var(--tint)" title={t('已連接')} detail={shortAddress(account.address)} trailing={null} onClick={() => void copyAddress()} ariaLabel={t('複製錢包地址')} />
                <Row icon="logout" iconColor="var(--sys-red)" title={t('中斷連接')} tone="destructive" onClick={() => void signOut()} />
              </>
            ) : (
              <>
                <Row leading={<GoogleLogo size={22} />} leadingSize={30} title={google.busy ? t('正在用 Google 登入…') : t('用 Google 登入')} tone="tint" chevron onClick={google.start} />
                <Row icon="wallet" iconColor="var(--tint)" title={t('連接錢包')} tone="tint" chevron onClick={() => setWallet(true)} />
              </>
            )}
          </Section>
        )}

        <Section header={t('資產')} footer={testnet ? (money ? t('測試網的錢沒有實際價值，只能用來試玩。') : t('測試網的額度只能試玩，不能提領。')) : undefined}>
          <Row icon="banknote" iconColor="var(--sys-green)" title={t('餘額')} detail={account ? `${fmtMoney(account.balance)} USDT` : '—'} />
          <Row icon="plus.circle" iconColor="var(--sys-blue)" title={t('儲值')} chevron onClick={() => setDeposit(true)} />
          {money ? (
            <Row icon="arrow.up.circle" iconColor="var(--sys-orange)" title={t('提領')} chevron onClick={withdraw} />
          ) : (
            <Row icon="arrow.up.circle" iconColor="var(--sys-gray)" title={t('提領')} detail={testnet ? t('不可用') : t('即將開放')} onClick={withdraw} />
          )}
          <Row icon="list.bullet" iconColor="var(--sys-indigo)" title={t('餘額明細')} chevron onClick={() => push('/account/ledger')} />
        </Section>

        {stats ? (
          <Section header={t('戰績')}>
            <Row title={t('已玩局數')} detail={<span className="t-num">{stats.plays}</span>} />
            <Row title={tc('勝率', 'stats')} detail={<span className="t-num">{stats.plays > 0 ? t('{winRate}（{wins} 勝）', { winRate: fmtPct(winRate), wins: stats.wins }) : '—'}</span>} />
            <Row title={t('總投入')} detail={<span className="t-num">{fmtMoney(stats.wagered)} USDT</span>} />
            <Row title={t('總回購')} detail={<span className="t-num">{fmtMoney(stats.returned)} USDT</span>} />
            <Row
              title={t('淨盈虧')}
              detail={
                <span className="t-num" style={{ color: stats.net > 0 ? 'var(--win)' : stats.net < 0 ? 'var(--loss)' : undefined, fontWeight: 600 }}>
                  {fmtSigned(stats.net)} USDT
                </span>
              }
            />
            <Row
              title={t('待賣回')}
              detail={<span className="t-num">{stats.pendingCount > 0 ? tn('{pendingCount} 張 · {pending} USDT', stats.pendingCount, { pendingCount: stats.pendingCount, pending: fmtMoney(stats.pending) }) : t('沒有')}</span>}
              chevron={stats.pendingCount > 0}
              onClick={stats.pendingCount > 0 ? () => push('/collection') : undefined}
            />
          </Section>
        ) : null}

        <Section header={t('外觀')}>
          <div className="acct-seg">
            <Segmented value={settings.theme} onChange={(v) => setSetting('theme', v)} options={THEME_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} label={t('外觀')} />
          </div>
          <div className="acct-seg">
            <div className="t-footnote t-2" style={{ marginBottom: 8 }}>{t('玻璃效果')}</div>
            <Segmented value={settings.glass} onChange={(v) => setSetting('glass', v)} options={GLASS_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} label={t('玻璃效果')} />
          </div>
        </Section>

        <Section header={t('語言')}>
          <div className="acct-seg">
            <Segmented<Locale> value={locale} onChange={changeLocale} options={LOCALE_OPTIONS} label={t('語言')} />
          </div>
        </Section>

        <Section header={tc('遊戲', 'settings')} footer={t('快速開卡會略過開卡動畫，只顯示結果。開卡後自動賣回會在每局結束時直接把卡賣回餘額。')}>
          <Row icon="speaker.wave" iconColor="var(--sys-pink)" title={t('音效')} trailing={<Switch checked={settings.sound} onChange={(v) => setSetting('sound', v)} label={t('音效')} />} />
          <Row icon="haptics" iconColor="var(--sys-purple)" title={t('觸感回饋')} trailing={<Switch checked={settings.haptics} onChange={(v) => setSetting('haptics', v)} label={t('觸感回饋')} />} />
          <Row icon="slowmo" iconColor="var(--sys-teal)" title={t('減少動態')} trailing={<Switch checked={settings.reduceMotion} onChange={(v) => setSetting('reduceMotion', v)} label={t('減少動態')} />} />
          <Row icon="bolt" iconColor="var(--sys-orange)" title={t('快速開卡')} trailing={<Switch checked={settings.quickReveal} onChange={(v) => setSetting('quickReveal', v)} label={t('快速開卡')} />} />
          <Row icon="arrow.uturn.left" iconColor="var(--sys-green)" title={t('開卡後自動賣回')} trailing={<Switch checked={settings.autoSell} onChange={(v) => setSetting('autoSell', v)} label={t('開卡後自動賣回')} />} />
        </Section>

        <Section footer={t('可以設定下注和虧損上限、遊戲時間提醒，或暫停一段時間。')}>
          <Row
            icon="timer"
            iconColor="var(--sys-teal)"
            title={t('遊戲限制與暫停')}
            detail={
              account?.play?.pause
                ? account.play.pause.forever
                  ? t('自我排除中')
                  : t('暫停到 {date}', { date: fmtDateTime(account.play.pause.until) })
                : undefined
            }
            chevron
            onClick={() => push(LIMITS_PATH)}
          />
        </Section>

        <Section>
          <Row icon="checkmark.shield" iconColor="var(--sys-green)" title={t('公平驗證')} chevron onClick={() => push('/fairness')} />
          <Row icon="questionmark.circle" iconColor="var(--sys-blue)" title={t('玩法說明')} chevron onClick={() => push('/help')} />
        </Section>

        <Section header={t('關於')} footer={t('Voxa Bet · 每一局都會開出一張收藏卡。')}>
          <Row title={t('網路')} detail={config?.network.name ?? '—'} wrap />
          <Row title={t('版本')} detail="2.0" />
        </Section>
      </List>

      <WalletSheet open={wallet} onClose={() => setWallet(false)} />
      <DepositSheet open={deposit} onClose={() => setDeposit(false)} />
      <WithdrawSheet open={withdrawOpen} onClose={() => setWithdrawOpen(false)} />
    </Page>
  );
}
