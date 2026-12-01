import { useState } from 'react';
import { useStore } from '../store';
import { Glass, PageHeader } from '../components/ui';

export default function Records() {
  const { records } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div>
      <PageHeader title="開局紀錄" sub="每筆都可展開看 VRF 證明、交易哈希與遊戲種子" />
      {records.length === 0 ? (
        <Glass className="p-6 text-center">
          <div className="text-4xl mb-2">📜</div>
          <div className="font-bold">還沒有紀錄</div>
          <p className="text-sm text-stone-500 mt-1">玩一局後，這裡會出現可驗證的開局紀錄。</p>
        </Glass>
      ) : (
        <div className="space-y-2">
          {records.map((r) => (
            <Glass key={r.id} className="p-4">
              <button className="w-full text-left" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm">{r.game} · {r.cardName}</span>
                  <span className="text-xs text-stone-500">{new Date(r.time).toLocaleString('zh-TW')}</span>
                </div>
                <div className="text-xs text-stone-500 mt-1">
                  {r.result} · 開局 {r.amount} · 回購 {r.buyback}
                </div>
              </button>
              {openId === r.id ? (
                <div className="mt-3 pt-3 border-t border-white/60 text-xs space-y-1.5 font-mono break-all">
                  <div><span className="text-stone-500 font-sans">局號：</span>{r.id}</div>
                  <div><span className="text-stone-500 font-sans">交易哈希：</span>{r.txHash}</div>
                  <div><span className="text-stone-500 font-sans">VRF 證明：</span>{r.vrf}</div>
                  <div><span className="text-stone-500 font-sans">遊戲種子：</span>{r.seed}</div>
                  <div className="font-sans text-stone-500">試玩版證明為展示值；正式版可在 BscScan 查交易、驗 Merkle Proof 與 VRF。</div>
                </div>
              ) : null}
            </Glass>
          ))}
        </div>
      )}
      <Glass className="p-4 mt-4">
        <div className="font-bold mb-1">全站最新開卡（模擬）</div>
        <div className="text-sm text-stone-600 space-y-1">
          <div>0x8f2a… 開出 UR 晨曦龍 · 回購 100</div>
          <div>0x3b91… 開出 SSR 金曜獅 · 回購 20</div>
          <div>0x71cd… 開出 SR 霜月兔 · 回購 10</div>
          <div>0xaa04… 開出 N 雲朵羊 · 回購 0</div>
        </div>
      </Glass>
    </div>
  );
}
