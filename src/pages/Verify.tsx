import { useState } from 'react';
import { MOCK_MERKLE_ROOT } from '../data';
import { Btn, Glass, PageHeader } from '../components/ui';

export default function Verify() {
  const [input, setInput] = useState('');
  const [result, setResult] = useState<string | null>(null);
  return (
    <div>
      <PageHeader title="公平驗證" sub="免登入工具：貼上局號，驗 Merkle Proof、VRF 與種子雜湊" />
      <Glass className="p-4 mb-4">
        <div className="text-sm font-bold mb-2">驗證局號</div>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="例如 PLAY-xxxxxx"
          className="w-full rounded-2xl border border-stone-200 bg-white/80 px-4 py-3 text-sm outline-none"
        />
        <Btn
          className="w-full mt-3"
          onClick={() => setResult(input.trim() ? '✓ 驗證通過（試玩版展示）：此局的卡在開賣前已在卡池清單內，回購價與鎖池時一致；VRF 證明格式正確。' : '請先輸入局號。')}
        >
          驗證
        </Btn>
        {result ? <p className="text-sm mt-3">{result}</p> : null}
      </Glass>
      <Glass className="p-4 mb-4">
        <div className="text-sm font-bold mb-2">本期 Merkle Root</div>
        <div className="font-mono text-xs break-all">{MOCK_MERKLE_ROOT}</div>
        <p className="text-xs text-stone-500 mt-2">每張卡資料做雜湊成葉節點，整池算出 Root 上鏈。開到卡時提供 Merkle Proof，任何人可驗證「這張卡開賣前就在池裡、回購價沒被改」。正式版 Root 由 PoolManager 合約寫入。</p>
      </Glass>
      <Glass className="p-4">
        <div className="text-sm font-bold mb-2">VRF 怎麼驗</div>
        <ol className="text-sm text-stone-600 space-y-1.5 list-decimal list-inside">
          <li>付款確認後合約請求隨機數（Chainlink VRF v2.5，Solana 用 Switchboard）。</li>
          <li>回調到帳才揭曉，後端 Math.random() 不能決定結果。</li>
          <li>每局保存 requestId、隨機數、種子雜湊，紀錄頁可展開查看。</li>
          <li>21 點發牌隨機與抽卡隨機是兩段，兩份證明都要留存。</li>
        </ol>
      </Glass>
    </div>
  );
}
