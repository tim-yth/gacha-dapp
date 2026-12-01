import { CARDS, PAYOUT_TABLE } from '../data';
import { useStore } from '../store';
import { Btn, CardArt, ChainBar, Glass, PageHeader, RarityBadge } from '../components/ui';
import type { Page } from '../store';

const GAMES: { id: Page; name: string; desc: string; icon: string; tag: string }[] = [
  { id: 'blackjack', name: '21 點開卡', desc: '標準 21 點，牌局決定稀有度池', icon: '🃏', tag: '首發主打' },
  { id: 'crash', name: '火箭開箱', desc: '倍率上升，隨時領取開箱', icon: '🚀', tag: '高刺激' },
  { id: 'dice', name: '骰子寶箱', desc: '滑桿選勝率，擲骰定寶箱', icon: '🎲', tag: '簡單明瞭' },
  { id: 'mines', name: '尋寶挖礦', desc: '5×5 棋盤，隨時收手', icon: '⛏️', tag: '策略' },
  { id: 'plinko', name: '彈珠掉落', desc: '選風險與排數，看球落哪格', icon: '🔮', tag: '輕鬆' },
];

const TICKER = [
  '🎉 0x8f2a… 開出 UR 晨曦龍（回購 100）',
  '🎉 0x3b91… 開出 SSR 金曜獅（回購 20）',
  '🎉 0x71cd… 開出 UR 月光狐（回購 50）',
  '🎉 0xaa04… 開出 SSR 星海鯨（回購 20）',
  '🎉 0x5e77… 開出 SR 霜月兔（回購 10）',
];

export default function Lobby() {
  const { go, plays, spent, earned, balance } = useStore();
  const featured = CARDS.filter((c) => c.rarity === 'SSR' || c.rarity === 'UR').slice(0, 6);
  return (
    <div>
      <div className="glass-dark rounded-[28px] p-5 mb-4 relative overflow-hidden">
        <div className="text-xs text-amber-300 font-bold">試玩版 · 1,000 試玩幣 · 不接真錢</div>
        <h1 className="text-3xl font-extrabold mt-2 leading-tight">星匣開卡<br />玩遊戲，開收藏。</h1>
        <p className="text-sm text-white/75 mt-2">21 點、Crash、Dice、Mines、Plinko — 輸贏不賠 USDT，改抽收藏卡 NFT，72 小時內可賣回。</p>
        <div className="flex gap-2 mt-4">
          <Btn onClick={() => go('blackjack')}>開始玩 21 點 →</Btn>
          <Btn variant="dark" onClick={() => go('pool')}>看本期卡池</Btn>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl glass py-2 mb-4">
        <div className="flex whitespace-nowrap anim-ticker w-max">
          {[...TICKER, ...TICKER].map((t, i) => (
            <span key={i} className="text-xs px-4 text-stone-600">{t}</span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2 mb-4 text-center">
        {[
          { label: '總開包', value: String(12840 + plays) },
          { label: '已回購', value: String(9640 + earned) },
          { label: '我的開局', value: String(plays) },
          { label: '我的餘額', value: String(balance) },
        ].map((s) => (
          <Glass key={s.label} className="py-3 px-1">
            <div className="font-extrabold text-base">{s.value}</div>
            <div className="text-[11px] text-stone-500">{s.label}</div>
          </Glass>
        ))}
      </div>

      <PageHeader title="選一款遊戲" sub="五款共用同一個獎池引擎，先玩牌局再抽卡" />
      <div className="grid grid-cols-1 gap-3 mb-6">
        {GAMES.map((g) => (
          <button key={g.id} onClick={() => go(g.id)} className="glass rounded-3xl p-4 flex items-center gap-4 text-left active:scale-[0.98] transition w-full">
            <span className="text-4xl">{g.icon}</span>
            <span className="flex-1">
              <span className="flex items-center gap-2">
                <span className="font-bold text-base">{g.name}</span>
                <span className="text-[11px] bg-amber-100 text-amber-700 rounded-full px-2 py-0.5 font-bold">{g.tag}</span>
              </span>
              <span className="block text-sm text-stone-500 mt-0.5">{g.desc}</span>
            </span>
            <span className="text-stone-400 text-xl">›</span>
          </button>
        ))}
      </div>

      <PageHeader title="本期精選" sub="SSR / UR 大獎卡，先看再開" />
      <div className="grid grid-cols-2 gap-3 mb-6">
        {featured.map((c) => (
          <button key={c.id} onClick={() => go('pool')} className="text-left active:scale-[0.98] transition">
            <CardArt card={c} />
            <div className="flex items-center justify-between mt-1.5 px-0.5">
              <RarityBadge rarity={c.rarity} size="sm" />
              <span className="text-xs font-bold text-amber-600">回購 {c.buyback}</span>
            </div>
          </button>
        ))}
      </div>

      <Glass className="p-4 mb-4">
        <div className="font-bold mb-2">新手 3 步</div>
        <ol className="text-sm text-stone-600 space-y-1.5 list-decimal list-inside">
          <li>點右上「連接錢包」（試玩版是模擬錢包）。</li>
          <li>選一款遊戲、選開局金額，玩一局。</li>
          <li>開出卡片後 72 小時內決定：賣回換試玩幣，或保留進收藏。</li>
        </ol>
      </Glass>

      <Glass className="p-4">
        <div className="font-bold mb-2">一包 10 試玩幣，期望值 9（莊家優勢 10%）</div>
        <div className="grid grid-cols-3 gap-2">
          {PAYOUT_TABLE.map((p) => (
            <div key={p.label} className="bg-white/60 rounded-2xl p-2 text-center">
              <div className="text-xs text-stone-500">{p.label} · {p.prob}</div>
              <div className="font-bold">回購 {p.buyback}</div>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-stone-500 mt-2">保證的是回購價，不是市價。回購價開賣前鎖進合約，事後改不了。已花 {spent} · 已回購 {earned}。</p>
      </Glass>

      <div className="mt-4">
        <div className="text-xs font-bold text-stone-500 mb-2">鏈選擇（首發 BSC）</div>
        <ChainBar />
      </div>
    </div>
  );
}
