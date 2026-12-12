// 首頁（Today + Wallet）: wallet login (guests), balance card, sell-back reminder, featured game,
// category shelves, recent big wins (live list, WinsFeed).
// Computer (≥ 768px): two rows on the same two columns — login｜wallet (signed in: balance｜
// reminder or collection card) and 今日精選｜最近大獎 — every card in a row the same height.
import { useState } from 'react';
import { Page } from '../app/Page';
import { AccountButton } from '../app/Avatar';
import { push, switchTab } from '../app/nav';
import { setGamesCategory } from '../app/search';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { AppIcon, NumberTicker, Skeleton } from '../ui/display';
import { showAlert, showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { getCardSummary, sellCards } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { CATEGORIES, GAMES } from '../../shared/catalog';
import { bumpData, useNow, useResource } from '../lib/data';
import { fmtCountdown, fmtMoney, fmtSigned } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { DepositSheet } from './DepositSheet';
import { WithdrawSheet } from './WithdrawSheet';
import { LoginCard } from './LoginCard';
import { ConnectionError, GameGrid, GameShelf, SectionTitle, openGame } from './parts';
import { WinsFeed } from './WinsFeed';
import { useDesktop } from '../ui/breakpoints';
import { BrandWordmark } from '../ui/brand';
import { t, tn } from '../lib/i18n';

const FEATURED = GAMES.filter((g) => g.featured);

export default function Home() {
  const { status, account, config, error } = useAccount();
  const [deposit, setDeposit] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const now = useNow(30_000);
  const summary = useResource('cards/summary', (s) => getCardSummary(s));
  const featured = FEATURED[Math.floor(now / 86400000) % FEATURED.length];
  const escrow = summary.data?.escrow;
  const desktop = useDesktop();

  const sellAll = async () => {
    if (!escrow) return;
    const ok = await showAlert({
      title: t('全部賣回？'),
      message: tn('{count} 張卡合計 {total} USDT 會回到餘額。', escrow.count, {
        count: escrow.count,
        total: fmtMoney(escrow.total),
      }),
      actions: [
        { label: t('取消'), value: false, tone: 'cancel' },
        { label: t('全部賣回'), value: true, tone: 'primary' },
      ],
    });
    if (!ok) return;
    try {
      const res = await sellCards({ all: true });
      sfx('coin');
      haptic('success');
      showBanner({ title: t('已賣回 ＋{total} USDT', { total: fmtMoney(res.total) }), subtitle: tn('{sold} 張卡', res.sold, { sold: res.sold }), tone: 'win', icon: 'banknote', iconColor: 'var(--win)' });
      bumpData();
    } catch (e) {
      haptic('error');
      showBanner({
        title: e instanceof ApiFailure ? e.message : t('賣回沒有完成，請再試一次'),
        tone: 'error',
        icon: 'exclamationmark.triangle',
        iconColor: 'var(--loss)',
      });
    }
  };

  const owned = summary.data ? Object.values(summary.data.owned).reduce((n, c) => n + c, 0) : null;

  return (
    <Page
      title={desktop ? "" : "Voxa Bet"}
      // Phones: the brand centered at the top. Computers: the brand and account are in the sidebar.
      large={!desktop}
      centerTitle={<BrandWordmark height={26} />}
      accessory={<AccountButton />}
    >
      <div className="pg-stack">
        {/* desktop: login and wallet side by side (display: contents on phones) */}
        <div className="home-top">
          {/* guests: sign in with a wallet */}
          <LoginCard />

          <div className="home-wallet">
            {/* balance */}
            <div className="pg-section">
              <div className="balance-card">
                <div className="balance-top">
                  <span>{t('餘額')}</span>
                  {config?.mode !== 'mainnet' ? <span className="balance-net">{t('測試網')}</span> : null}
                </div>
                <div className="balance-amount">
                  {status === 'ready' && account ? (
                    <NumberTicker value={account.balance} format={fmtMoney} />
                  ) : (
                    <Skeleton width={170} height={40} radius={10} style={{ background: 'rgba(255,255,255,0.25)' }} />
                  )}
                  <small>USDT</small>
                </div>
                {account && account.stats.plays > 0 ? (
                  <div className="t-footnote" style={{ marginTop: 4, color: 'rgba(255,255,255,0.82)' }}>
                    {tn('已玩 {plays} 局 · 淨盈虧 {net}', account.stats.plays, {
                      plays: account.stats.plays,
                      net: fmtSigned(account.stats.net),
                    })}
                  </div>
                ) : null}
                <div className="balance-actions">
                  <Button size="small" icon="plus" className="on-color-strong" tone="gray" onClick={() => setDeposit(true)}>
                    {t('儲值')}
                  </Button>
                  {config?.money ? (
                    <Button size="small" icon="arrow.up" className="on-color" tone="gray" onClick={() => setWithdraw(true)}>
                      {t('提領')}
                    </Button>
                  ) : null}
                  <Button size="small" icon="list.bullet" className="on-color" tone="gray" onClick={() => push('/account/ledger')}>
                    {t('明細')}
                  </Button>
                </div>
              </div>
            </div>

            {/* sell-back reminder */}
            {escrow && escrow.count > 0 ? (
              <div className="pg-section">
                <div className="remind">
                  <span className="remind-icon">
                    <Icon name="timer" size={22} weight={2} />
                  </span>
                  <button
                    type="button"
                    className="row-hit"
                    style={{
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 1,
                    }}
                    onClick={() => push('/collection')}
                  >
                    <span className="t-headline">
                      {tn('{count} 張卡可賣回', escrow.count, {
                        count: escrow.count,
                      })}
                    </span>
                    <span className="t-footnote t-2">
                      {t('合計 {total} USDT', {
                        total: fmtMoney(escrow.total),
                      })}
                      {escrow.nextExpiresAt
                        ? t(' · 最快 {v} 後自動賣回', {
                            v: fmtCountdown(escrow.nextExpiresAt - now),
                          })
                        : ''}
                    </span>
                  </button>
                  <Button size="small" tone="gray" onClick={sellAll}>
                    {t('全部賣回')}
                  </Button>
                </div>
              </div>
            ) : desktop && owned !== null ? (
              /* computer: the wallet column always has a second card — the collection */
              <div className="pg-section">
                <div className="remind" data-kind="collection">
                  <span className="remind-icon">
                    <Icon name="rectangle.stack" size={21} weight={2} />
                  </span>
                  <button
                    type="button"
                    className="row-hit"
                    style={{
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 1,
                    }}
                    onClick={() => push('/collection')}
                  >
                    <span className="t-headline">{t('收藏')}</span>
                    <span className="t-footnote t-2">
                      {owned > 0 ? tn('已收藏 {count} 張卡', owned, { count: owned }) : t('每一局都會開出一張收藏卡')}
                    </span>
                  </button>
                  <Button size="small" tone="gray" onClick={() => push('/collection')}>
                    {t('查看')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {status === 'error' && !account ? <ConnectionError message={error} /> : null}

        {/* featured (desktop: recent big wins beside it) */}
        <div className="home-feature">
          {featured ? (
            <div className="pg-section">
              <button type="button" className="feature" data-press="soft" onClick={() => openGame(featured.id)} aria-label={t('精選：{name}', { name: t(featured.name) })}>
                <img src={featured.cover} alt="" decoding="async" />
                {desktop ? <img className="feature-blur" src={featured.coverSmall} alt="" decoding="async" /> : null}
                <div className="feature-top">
                  <div className="feature-eyebrow">{t('今日精選')}</div>
                  <div className="feature-title">{t(featured.name)}</div>
                </div>
                <div className="feature-bar">
                  <AppIcon src={featured.coverSmall} size={44} alt="" />
                  <span className="game-row-main">
                    <span className="game-row-name">{t(featured.name)}</span>
                    <span className="game-row-pitch">{t(featured.pitch)}</span>
                  </span>
                  <span className="get-btn">{t('開始')}</span>
                </div>
              </button>
            </div>
          ) : null}
          {desktop ? <WinsFeed desktop /> : null}
        </div>

        {/* shelves */}
        {CATEGORIES.map((c) => (
          <section key={c.id}>
            <SectionTitle
              title={t(c.name)}
              sub={t(c.blurb)}
              action={
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setGamesCategory(c.id);
                    switchTab('games', { popToRoot: true });
                  }}
                >
                  {t('全部')}
                </button>
              }
            />
            {desktop ? <GameGrid games={GAMES.filter((g) => g.category === c.id)} /> : <GameShelf games={GAMES.filter((g) => g.category === c.id)} />}
          </section>
        ))}

        {/* recent big wins (live) */}
        {desktop ? null : <WinsFeed desktop={false} />}
      </div>
      <DepositSheet open={deposit} onClose={() => setDeposit(false)} />
      <WithdrawSheet open={withdraw} onClose={() => setWithdraw(false)} />
    </Page>
  );
}
