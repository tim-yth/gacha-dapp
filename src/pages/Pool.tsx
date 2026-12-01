import { useState } from 'react';
import { fmtMoney } from '../format';
import { CARDS, PAYOUT_TABLE } from '../data';
import type { Rarity } from '../data';
import { CardArt, Glass, PageHeader, RarityBadge } from '../components/ui';

export default function Pool() {
  const [filter, setFilter] = useState<'ALL' | Rarity>('ALL');
  const list = filter === 'ALL' ? CARDS : CARDS.filter((c) => c.rarity === filter);
  const totalRemaining = CARDS.reduce((s, c) => s + c.remaining, 0);
  return (
    <div>
      <PageHeader title="本期卡池" sub={`第 1 期 · 星塵初版 + 極光系列 · 剩餘 ${totalRemaining} 張 · 1 包 10 USDT`} />
      <div className="flex gap-2 overflow-x-auto no-scrollbar mb-4 pool-row">
        {(['ALL', 'N', 'R', 'SR', 'SSR', 'UR'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${filter === f ? 'btn-gold' : 'surface'}`}>
            {f === 'ALL' ? '全部' : f}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        {list.map((c) => (
          <div key={c.id}>
            <CardArt card={c} />
            <div className="flex items-center justify-between mt-1.5">
              <RarityBadge rarity={c.rarity} size="sm" />
              <span className="text-xs font-bold text-gold-300">參考回購 {fmtMoney(c.buyback)} USDT</span>
            </div>
            <div className="text-[11px] text-mist mt-0.5 px-0.5">
              {c.backing === 'physical' ? '實體 RWA · ' : '自製 NFT · '}剩餘 {c.remaining} 張 · {c.cert}
            </div>
          </div>
        ))}
      </div>
      <Glass className="p-4">
        <div className="font-bold mb-2">賠付表（10 元包）</div>
        <p className="t-sub" style={{ marginBottom: 8 }}>回購價 = 下注 × 該局遊戲倍率（卡面價只是參考，實際賣回以該局倍率計）。</p>
        {PAYOUT_TABLE.map((p) => (
          <div key={p.label} className="flex justify-between text-sm py-1 border-b border-white/10 last:border-0">
            <span>{p.label} · {p.prob}</span>
            {p.buyback < 0 ? <span className="font-bold">按倍率計</span> : <span className="font-bold">回購 {fmtMoney(p.buyback)} USDT</span>}
          </div>
        ))}
      </Glass>
    </div>
  );
}
