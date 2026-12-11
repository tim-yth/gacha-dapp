// 首頁（Today + Wallet）: wallet login (guests), balance card, sell-back reminder, featured game,
// category shelves, recent big wins (real data only).
import { useState } from 'react';
import { Page } from '../app/Page';
import { AccountButton } from '../app/Avatar';
import { push, switchTab } from '../app/nav';
import { setGamesCategory } from '../app/search';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { AppIcon, Badge, NumberTicker, Skeleton } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { showAlert, showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { getCardSummary, getWinFeed, sellCards } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { CATEGORIES, GAMES, GAME_BY_ID } from '../../shared/catalog';
import { bumpData, useNow, useResource } from '../lib/data';
import { fmtCountdown, fmtLongDate, fmtMoney, fmtMult, fmtSigned } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { DepositSheet } from './DepositSheet';
import { WithdrawSheet } from './WithdrawSheet';
import { LoginCard } from './LoginCard';
import { ConnectionError, GameShelf, SectionTitle, openGame } from './parts';

const FEATURED = GAMES.filter((g) => g.featured);

export default function Home() {
  const { status, account, config, error } = useAccount();
  const [deposit, setDeposit] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const now = useNow(30_000);
  const summary = useResource('cards/summary', (s) => getCardSummary(s));
  const wins = useResource('feed/wins', (s) => getWinFeed(s));
  const featured = FEATURED[Math.floor(now / 86400000) % FEATURED.length];
  const escrow = summary.data?.escrow;

  const sellAll = async () => {
    if (!escrow) return;
    const ok = await showAlert({
      title: '全部賣回？',
      message: `${escrow.count} 張卡合計 ${fmtMoney(escrow.total)} USDT 會回到餘額。`,
      actions: [
        { label: '取消', value: false, tone: 'cancel' },
        { label: '全部賣回', value: true, tone: 'primary' },
      ],
    });
    if (!ok) return;
    try {
      const res = await sellCards({ all: true });
      sfx('coin');
      haptic('success');
      showBanner({ title: `已賣回 ＋${fmtMoney(res.total)} USDT`, subtitle: `${res.sold} 張卡`, tone: 'win', icon: 'banknote', iconColor: 'var(--win)' });
      bumpData();
    } catch (e) {
      haptic('error');
      showBanner({ title: e instanceof ApiFailure ? e.message : '賣回沒有完成，請再試一次', tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    }
  };

  return (
    <Page title="今天" large eyebrow={fmtLongDate(now)} accessory={<AccountButton />}>
      <div className="pg-stack">
        {/* guests: sign in with a wallet */}
        <LoginCard />

        {/* balance */}
        <div className="pg-section">
          <div className="balance-card">
            <div className="balance-top">
              <span>餘額</span>
              {config?.mode !== 'mainnet' ? <span className="balance-net">測試網</span> : null}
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
                已玩 {account.stats.plays} 局 · 淨盈虧 {fmtSigned(account.stats.net)}
              </div>
            ) : null}
            <div className="balance-actions">
              <Button size="small" icon="plus" className="on-color-strong" tone="gray" onClick={() => setDeposit(true)}>
                儲值
              </Button>
              {config?.money ? (
                <Button size="small" icon="arrow.up" className="on-color" tone="gray" onClick={() => setWithdraw(true)}>
                  提領
                </Button>
              ) : null}
              <Button size="small" icon="list.bullet" className="on-color" tone="gray" onClick={() => push('/account/ledger')}>
                明細
              </Button>
            </div>
          </div>
        </div>

        {status === 'error' && !account ? <ConnectionError message={error} /> : null}

        {/* sell-back reminder */}
        {escrow && escrow.count > 0 ? (
          <div className="pg-section">
            <div className="remind">
              <span className="remind-icon">
                <Icon name="timer" size={22} weight={2} />
              </span>
              <button type="button" className="row-hit" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 1 }} onClick={() => push('/collection')}>
                <span className="t-headline">{escrow.count} 張卡可賣回</span>
                <span className="t-footnote t-2">
                  合計 {fmtMoney(escrow.total)} USDT
                  {escrow.nextExpiresAt ? ` · 最快 ${fmtCountdown(escrow.nextExpiresAt - now)} 後到期` : ''}
                </span>
              </button>
              <Button size="small" tone="gray" onClick={sellAll}>
                全部賣回
              </Button>
            </div>
          </div>
        ) : null}

        {/* featured */}
        {featured ? (
          <div className="pg-section">
            <button type="button" className="feature" data-press="soft" onClick={() => openGame(featured.id)} aria-label={`精選：${featured.name}`}>
              <img src={featured.cover} alt="" decoding="async" />
              <div className="feature-top">
                <div className="feature-eyebrow">今日精選</div>
                <div className="feature-title">{featured.name}</div>
              </div>
              <div className="feature-bar">
                <AppIcon src={featured.coverSmall} size={44} alt="" />
                <span className="game-row-main">
                  <span className="game-row-name">{featured.name}</span>
                  <span className="game-row-pitch">{featured.pitch}</span>
                </span>
                <span className="get-btn">開始</span>
              </div>
            </button>
          </div>
        ) : null}

        {/* shelves */}
        {CATEGORIES.map((c) => (
          <section key={c.id}>
            <SectionTitle
              title={c.name}
              sub={c.blurb}
              action={
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setGamesCategory(c.id);
                    switchTab('games', { popToRoot: true });
                  }}
                >
                  全部
                </button>
              }
            />
            <GameShelf games={GAMES.filter((g) => g.category === c.id)} />
          </section>
        ))}

        {/* recent big wins (real data only) */}
        {wins.data && wins.data.wins.length > 0 ? (
          <List>
            <Section header="最近大獎" prominent>
              {wins.data.wins.slice(0, 6).map((w, i) => {
                const g = GAME_BY_ID[w.game];
                return (
                  <Row
                    key={`${w.at}-${i}`}
                    leading={g ? <AppIcon src={g.coverSmall} size={40} alt="" /> : null}
                    leadingSize={40}
                    title={`${w.displayName} · ${g?.name ?? ''}`}
                    subtitle={`回購 ${fmtMoney(w.payout)} USDT`}
                    trailing={<Badge color="var(--win)">{fmtMult(w.mult)}</Badge>}
                    onClick={g ? () => openGame(g.id) : undefined}
                  />
                );
              })}
            </Section>
          </List>
        ) : null}
      </div>
      <DepositSheet open={deposit} onClose={() => setDeposit(false)} />
      <WithdrawSheet open={withdraw} onClose={() => setWithdraw(false)} />
    </Page>
  );
}
