import { useStore } from '../store';
import { Icon } from '../components/icons';
import type { IconName } from '../components/icons';
import type { Page } from '../store';
import { PageHeader } from '../components/ui';
import { NEW_GAMES } from './NewGames';

const GAMES: { id: Page; name: string; desc: string; icon: IconName; tag: string }[] = [
  { id: 'blackjack', name: '21 點開卡', desc: '標準 21 點，牌局決定回購倍率', icon: 'blackjack', tag: '首發主打' },
  { id: 'crash', name: '火箭開箱', desc: '倍率上升，隨時領取開箱', icon: 'rocket', tag: '高刺激' },
  { id: 'dice', name: '骰子寶箱', desc: '滑桿選勝率，擲骰定寶箱', icon: 'dice', tag: '簡單明瞭' },
  { id: 'mines', name: '尋寶挖礦', desc: '5×5 棋盤，隨時收手', icon: 'pickaxe', tag: '策略' },
  { id: 'plinko', name: '彈珠掉落', desc: '選風險與排數，看球落哪格', icon: 'plinko', tag: '輕鬆' },
  ...NEW_GAMES.map((g) => ({ id: g.id, name: g.name, desc: g.desc, icon: g.icon, tag: g.tag })),
];

/** 遊戲大廳：底部導覽「遊戲」的目的地，25 款都能選（不是只跳 21 點）。 */
export default function Games() {
  const { go } = useStore();
  return (
    <div>
      <PageHeader title="選一款遊戲" sub="25 款遊戲，每局結果直接決定回購倍率：贏多少倍，卡就值多少錢" />
      <div className="surface">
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
    </div>
  );
}
