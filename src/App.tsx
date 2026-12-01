import { useState } from 'react';
import { StoreProvider, useStore } from './store';
import type { Page } from './store';
import { ChainBar, RevealModal, WalletModal } from './components/ui';
import Lobby from './pages/Lobby';
import Blackjack from './pages/Blackjack';
import Crash from './pages/Crash';
import Dice from './pages/Dice';
import Mines from './pages/Mines';
import Plinko from './pages/Plinko';
import Pool from './pages/Pool';
import Collection from './pages/Collection';
import Records from './pages/Records';
import Verify from './pages/Verify';
import Help from './pages/Help';

const NAV: { id: Page; label: string; icon: string }[] = [
  { id: 'lobby', label: '大廳', icon: '🏠' },
  { id: 'pool', label: '卡池', icon: '🃏' },
  { id: 'collection', label: '收藏', icon: '🗂️' },
  { id: 'records', label: '紀錄', icon: '📜' },
  { id: 'verify', label: '驗證', icon: '🔍' },
  { id: 'help', label: '說明', icon: '❓' },
];

function Shell() {
  const { page, go, connected, walletName, balance, chain, animOn, setAnimOn, resetAll } = useStore();
  const [walletOpen, setWalletOpen] = useState(false);

  return (
    <div className="min-h-screen pb-28">
      <header className="sticky top-0 z-40">
        <div className="glass border-x-0 border-t-0 rounded-none px-4 py-3">
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <button onClick={() => go('lobby')} className="flex items-center gap-2 active:scale-95 transition">
              <span className="text-2xl">✦</span>
              <span className="font-extrabold text-lg tracking-tight">星匣</span>
              <span className="text-[10px] bg-amber-100 text-amber-700 rounded-full px-2 py-0.5 font-bold">試玩版</span>
            </button>
            <div className="flex-1" />
            <button
              onClick={() => setAnimOn(!animOn)}
              className="glass rounded-full px-3 py-1.5 text-xs font-bold"
              title="動畫開關"
            >
              {animOn ? '✨ 動畫開' : '動畫關'}
            </button>
            {connected ? (
              <button onClick={() => go('collection')} className="glass rounded-full px-3 py-1.5 text-xs font-bold">
                💰 {balance} · {chain.toUpperCase()}
              </button>
            ) : null}
            <button
              onClick={() => setWalletOpen(true)}
              className="btn-primary rounded-full px-4 py-2 text-sm font-bold text-white"
            >
              {connected ? walletName : '連接錢包'}
            </button>
          </div>
          <div className="max-w-3xl mx-auto mt-2">
            <ChainBar />
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4">
        {page === 'lobby' ? <Lobby /> : null}
        {page === 'blackjack' ? <Blackjack /> : null}
        {page === 'crash' ? <Crash /> : null}
        {page === 'dice' ? <Dice /> : null}
        {page === 'mines' ? <Mines /> : null}
        {page === 'plinko' ? <Plinko /> : null}
        {page === 'pool' ? <Pool /> : null}
        {page === 'collection' ? <Collection /> : null}
        {page === 'records' ? <Records /> : null}
        {page === 'verify' ? <Verify /> : null}
        {page === 'help' ? <Help /> : null}
        <footer className="text-center text-[11px] text-stone-400 mt-8 pb-2">
          星匣 StarBox · 遊戲化收藏 DApp 試玩版 · 試玩幣不可兌換 · 正式版須經審計與法律意見書<br />
          <button onClick={resetAll} className="underline mt-1">重置試玩（餘額回 1,000）</button>
        </footer>
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-40">
        <div className="glass border-x-0 border-b-0 rounded-none">
          <div className="max-w-3xl mx-auto grid grid-cols-6 py-2">
            {NAV.map((n) => (
              <button
                key={n.id}
                onClick={() => go(n.id)}
                className={`flex flex-col items-center text-[11px] font-bold py-1 ${page === n.id ? 'text-amber-600' : 'text-stone-500'}`}
              >
                <span className="text-xl leading-none">{n.icon}</span>
                {n.label}
              </button>
            ))}
          </div>
        </div>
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
