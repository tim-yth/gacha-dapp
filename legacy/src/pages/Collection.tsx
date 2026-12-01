import { useState } from 'react';
import { fmtMoney } from '../format';
import { fmtCountdown, useStore } from '../store';
import { CardArt, Glass, PageHeader, RarityBadge } from '../components/ui';
import { Icon } from '../components/icons';

type Tab = 'escrow' | 'kept' | 'sold' | 'redeeming';

export default function Collection() {
  const { collection, sellBack, keepCard, redeem } = useStore();
  const [tab, setTab] = useState<Tab>('escrow');
  const tabs: { id: Tab; label: string }[] = [
    { id: 'escrow', label: '託管中' },
    { id: 'kept', label: '已入錢包' },
    { id: 'sold', label: '已賣回' },
    { id: 'redeeming', label: '兌換中' },
  ];
  const list = collection.filter((c) => c.status === tab);
  return (
    <div>
      <PageHeader title="我的收藏" sub="託管中的卡 72 小時內可賣回；逾期自動轉入錢包" />
      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${tab === t.id ? 'btn-gold' : 'surface'}`}>
            {t.label}（{collection.filter((c) => c.status === t.id).length}）
          </button>
        ))}
      </div>
      {collection.length === 0 ? (
        <Glass className="p-6 text-center">
          <span className="icon-tile" style={{ margin: '0 auto 12px' }}><Icon name="collection" size={22} /></span>
          <div className="font-bold">還沒有卡片</div>
          <p className="text-sm text-mist mt-1">去玩一局，開出你的第一張收藏卡。</p>
        </Glass>
      ) : list.length === 0 ? (
        <Glass className="p-6 text-center text-sm text-mist">這一分類目前沒有卡片。</Glass>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {list.map((item) => (
            <div key={item.uid}>
              <CardArt card={item.card} />
              <div className="flex items-center justify-between mt-1.5">
                <RarityBadge rarity={item.card.rarity} size="sm" />
                <span className="text-xs font-bold text-gold-300">回購 {fmtMoney(item.buyback)} USDT</span>
              </div>
              <div className="text-[11px] text-mist mt-0.5 px-0.5">
                {item.game} · {new Date(item.obtainedAt).toLocaleString('zh-TW')}
              </div>
              {item.status === 'escrow' ? (
                <div className="mt-1.5">
                  <div className="text-[11px] text-gold-600 font-bold mb-1">剩餘 {fmtCountdown(item.expiresAt)}</div>
                  <div className="flex gap-1.5">
                    <button onClick={() => sellBack(item.uid)} className="flex-1 btn-gold rounded-xl py-2 text-xs font-bold text-white">賣回 +{fmtMoney(item.buyback)} USDT</button>
                    <button onClick={() => keepCard(item.uid)} className="flex-1 glass rounded-xl py-2 text-xs font-bold">保留</button>
                  </div>
                </div>
              ) : null}
              {item.status === 'kept' ? (
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    onClick={() => redeem(item.uid)}
                    className="flex-1 glass rounded-xl py-2 text-xs font-bold"
                  >
                    {item.card.backing === 'physical' ? '申請寄送實體' : '申請實體兌換'}
                  </button>
                </div>
              ) : null}
              {item.status === 'redeeming' ? (
                <div className="mt-1.5 text-[11px] text-mist">兌換申請已建立：運費約 20–50 美元，7–14 天寄達，請填寫收件資料。</div>
              ) : null}
              {item.status === 'sold' ? (
                <div className="mt-1.5 text-[11px] text-mist">已賣回，NFT 已燒毀，{fmtMoney(item.buyback)} 已回錢包。</div>
              ) : null}
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-mist mt-2">實體卡兌換：小卡運費可能高於卡價，不鼓勵兌換；$50 以上大獎卡再申請較划算。報關品名為收藏卡，稅金依收件國規定由收件人承擔。</p>
    </div>
  );
}
