import { CARDS } from '../data';
import { fmtMoney } from '../format';
import { useStore } from '../store';
import { Btn, CardArt, Pnl } from '../components/ui';
import { Icon } from '../components/icons';
import type { IconName } from '../components/icons';
import type { Page } from '../store';
import { NEW_GAMES } from './NewGames';

const GAMES: { id: Page; name: string; desc: string; icon: IconName; tag: string }[] = [
  { id: 'blackjack', name: '21 點開卡', desc: '標準 21 點，牌局決定回購倍率', icon: 'blackjack', tag: '首發主打' },
  { id: 'crash', name: '火箭開箱', desc: '倍率上升，隨時領取開箱', icon: 'rocket', tag: '高刺激' },
  { id: 'dice', name: '骰子寶箱', desc: '滑桿選勝率，擲骰定寶箱', icon: 'dice', tag: '簡單明瞭' },
  { id: 'mines', name: '尋寶挖礦', desc: '5×5 棋盤，隨時收手', icon: 'pickaxe', tag: '策略' },
  { id: 'plinko', name: '彈珠掉落', desc: '選風險與排數，看球落哪格', icon: 'plinko', tag: '輕鬆' },
  ...NEW_GAMES.map((g) => ({ id: g.id, name: g.name, desc: g.desc, icon: g.icon, tag: g.tag })),
];

export default function Lobby() {
  const { go, plays, balance } = useStore();
  const featured = CARDS.filter((c) => c.rarity === 'SSR' || c.rarity === 'UR').slice(0, 3);
  return (
    <div>
      <div className="glass-strong rise-in" style={{ borderRadius: 28, padding: 20, marginBottom: 20 }}>
        <div className="t-caption" style={{ color: 'var(--color-gold-300)' }}>BSC 首發 · USDT 支付 · NFT 收藏</div>
        <h1 className="t-display" style={{ marginTop: 8, fontSize: 30, lineHeight: '36px' }}>玩遊戲，<br />開收藏。</h1>
        <p className="t-sub" style={{ marginTop: 8 }}>玩一局，抽一張收藏卡 NFT，72 小時內可賣回。</p>
        <div className="flex gap-2 mt-4">
          <Btn onClick={() => go('blackjack')}>開始玩 21 點</Btn>
          <Btn variant="ghost" onClick={() => go('pool')}>看本期卡池</Btn>
        </div>
      </div>

      <Pnl />

      <div className="t-caption" style={{ color: 'var(--color-mist)', marginBottom: 10 }}>選一款遊戲 · 25 款</div>
      <div className="surface" style={{ marginBottom: 20 }}>
        {GAMES.map((g) => (
          <button key={g.id} onClick={() => go(g.id)} className="list-row">
            <span className="icon-tile"><Icon name={g.icon} size={22} /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="t-body" style={{ fontWeight: 600, display: 'block' }}>
                {g.name}
                <span style={{ fontSize: 11, color: 'var(--color-gold-300)', fontWeight: 700, marginLeft: 8 }}>{g.tag}</span>
              </span>
              <span className="t-sub">{g.desc}</span>
            </span>
            <Icon name="chevron" size={18} />
          </button>
        ))}
      </div>

      <div className="flex items-baseline justify-between" style={{ marginBottom: 10 }}>
        <div className="t-caption" style={{ color: 'var(--color-mist)' }}>本期精選 · 大獎卡</div>
        <button onClick={() => go('pool')} className="t-sub" style={{ color: 'var(--color-gold-300)', fontWeight: 600 }}>全部卡池</button>
      </div>
      <div className="snap-x" style={{ gap: 12, paddingBottom: 4 }}>
        {featured.map((c, i) => (
          <button key={c.id} onClick={() => go('pool')} className="snap-slide" data-active={i === 0} style={{ width: 168, textAlign: 'left' }}>
            <CardArt card={c} size="sm" />
            <div className="flex items-center justify-between mt-2">
              <span className="t-sub t-num" style={{ color: 'var(--color-gold-300)', fontWeight: 700 }}>參考回購 {fmtMoney(c.buyback)} USDT</span>
              <span className="t-sub">{c.rarity}</span>
            </div>
          </button>
        ))}
      </div>

      <p className="t-sub mt-5" style={{ textAlign: 'center' }}>
        餘額 {fmtMoney(balance)} USDT · 已開局 {plays} 次
      </p>
    </div>
  );
}
