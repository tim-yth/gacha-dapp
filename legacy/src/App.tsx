import { useEffect, useRef, useState } from 'react';
import { fmtMoney } from './format';
import { StoreProvider, useStore } from './store';
import type { Page } from './store';
import { RevealModal, WalletModal, WALLET_LOGOS } from './components/ui';
import { BrandMark, Icon } from './components/icons';
import type { IconName } from './components/icons';
import Lobby from './pages/Lobby';
import Games from './pages/Games';
import Blackjack from './pages/Blackjack';
import Crash from './pages/Crash';
import Dice from './pages/Dice';
import Mines from './pages/Mines';
import Plinko from './pages/Plinko';
import Pool from './pages/Pool';
import NewGame, { NEW_GAME_IDS } from './pages/NewGames';
import Collection from './pages/Collection';
import Records from './pages/Records';
import Verify from './pages/Verify';
import Help from './pages/Help';
import Me from './pages/Me';

const NAV: { id: Page; label: string; icon: IconName }[] = [
  { id: 'lobby', label: '大廳', icon: 'home' },
  { id: 'games', label: '遊戲', icon: 'games' },
  { id: 'pool', label: '卡池', icon: 'pool' },
  { id: 'collection', label: '收藏', icon: 'collection' },
  { id: 'me', label: '我的', icon: 'me' },
];
const NAV_IDS = NAV.map((n) => n.id);
const ORDER: Page[] = ['lobby', 'games', 'blackjack', 'crash', 'dice', 'mines', 'plinko', ...NEW_GAME_IDS, 'pool', 'collection', 'records', 'verify', 'help', 'me'];
const GAMES: Page[] = ['blackjack', 'crash', 'dice', 'mines', 'plinko', ...NEW_GAME_IDS];

function Shell() {
  const { page, go, connected, walletName, balance, animOn } = useStore();
  const [walletOpen, setWalletOpen] = useState(false);
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const prevRef = useRef<Page>('lobby');
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const from = ORDER.indexOf(prevRef.current);
    const to = ORDER.indexOf(page);
    if (to !== from) setDir(to > from ? 'fwd' : 'back');
    prevRef.current = page;
  }, [page]);

  // 導覽高亮：遊戲內頁也算「遊戲」
  const activeIdx = GAMES.includes(page) ? 1 : Math.max(0, NAV_IDS.indexOf(page));
  const focus = GAMES.includes(page);

  function navTo(p: Page) {
    go(p);
  }

  function onTouchStart(e: React.TouchEvent) {
    // 手指落在橫向卡排 / 卡片 / 拉桿上時，不攔截：讓它自己橫滑或縱向滾動
    const t = e.target as HTMLElement;
    if (t.closest('.snap-x, .cc-tilt, input[type="range"], .pool-row, .seg')) { touchRef.current = null; return; }
    const tt = e.touches[0];
    touchRef.current = { x: tt.clientX, y: tt.clientY };
  }
  function onTouchEnd(e: React.TouchEvent) {
    const s = touchRef.current;
    if (!s) return;
    touchRef.current = null;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (GAMES.includes(page)) {
      if (dx > 0) navTo('games');
      return;
    }
    const i = NAV_IDS.indexOf(page);
    if (i < 0) return;
    if (dx < 0 && i < NAV_IDS.length - 1) navTo(NAV_IDS[i + 1]);
    if (dx > 0 && i > 0) navTo(NAV_IDS[i - 1]);
  }

  return (
    <div className="app" data-focus={focus} data-motion={animOn ? 'on' : 'off'}>
      <div className="sky" />
      <header className="topbar">
        <button onClick={() => navTo('lobby')} className="topbar-brand" aria-label="回大廳">
          <BrandMark size={28} />
          <span className="t-title">星匣</span>
        </button>
        <div className="flex-1" />
        {connected ? (
          <button onClick={() => navTo('collection')} className="balance-pill glass rounded-full px-3 py-1.5 t-num">
            {fmtMoney(balance)} USDT
          </button>
        ) : null}
        <button onClick={() => setWalletOpen(true)} className="btn btn-gold btn-sm wallet-btn">
          {connected && WALLET_LOGOS[walletName] ? (
            <img src={WALLET_LOGOS[walletName]} alt={walletName + ' Logo'} style={{ width: 18, height: 18, borderRadius: '50%', background: '#fff', padding: 1, flexShrink: 0 }} />
          ) : null}
          <span className="ellipsis">{connected ? walletName : '連接錢包'}</span>
        </button>
      </header>

      <div className="stage">
        <div
          key={page}
          className={`screen ${dir === 'fwd' ? 'screen-enter-fwd' : 'screen-enter-back'}`}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <div className="screen-sheen" />
          {page === 'lobby' ? <Lobby /> : null}
          {page === 'games' ? <Games /> : null}
          {page === 'blackjack' ? <Blackjack /> : null}
          {page === 'crash' ? <Crash /> : null}
          {page === 'dice' ? <Dice /> : null}
          {page === 'mines' ? <Mines /> : null}
          {page === 'plinko' ? <Plinko /> : null}
          {NEW_GAME_IDS.includes(page) ? <NewGame id={page} /> : null}
          {page === 'pool' ? <Pool /> : null}
          {page === 'collection' ? <Collection /> : null}
          {page === 'records' ? <Records /> : null}
          {page === 'verify' ? <Verify /> : null}
          {page === 'help' ? <Help /> : null}
          {page === 'me' ? <Me /> : null}
          <footer className="text-center mt-10 pb-2" style={{ fontSize: 11, color: 'var(--color-dusk)' }}>
            星匣 StarBox · 遊戲化收藏 DApp
          </footer>
        </div>
      </div>

      <nav className="navbar glass-strong" aria-label="主導覽">
        <div
          className="nav-pill"
          style={{ width: 'calc((100% - 12px) / 5)', transform: `translateX(${activeIdx * 100}%)` }}
        />
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => navTo(n.id)}
            className="nav-item"
            aria-current={page === n.id || (n.id === 'games' && GAMES.includes(page)) ? 'page' : undefined}
          >
            <Icon name={n.icon} size={22} />
            <span className="nav-label">{n.label}</span>
          </button>
        ))}
      </nav>

      {walletOpen ? <WalletModal onClose={() => setWalletOpen(false)} /> : null}
      <RevealModal />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
