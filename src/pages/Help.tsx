import { CHAINS } from '../data';
import { Glass, PageHeader } from '../components/ui';

export default function Help() {
  return (
    <div>
      <PageHeader title="說明中心" sub="玩法、回購、實體兌換、Gas" />
      <div className="space-y-3">
        <Glass className="p-4">
          <div className="font-bold mb-1">這是什麼？</div>
          <p className="text-sm text-stone-600">星匣是遊戲化收藏 DApp 試玩版：你玩 21 點、Crash、Dice、Mines、Plinko，抽到收藏卡 NFT。卡在 72 小時內可按卡上寫的回購價賣回，逾期則 NFT 轉入你的錢包。</p>
        </Glass>
        <Glass className="p-4">
          <div className="font-bold mb-1">回購規則</div>
          <p className="text-sm text-stone-600">每張卡的回購價就是卡上寫的值，賣回金額不另扣手續費（Gas 由用戶付）。</p>
        </Glass>
        <Glass className="p-4">
          <div className="font-bold mb-1">實體兌換</div>
          <p className="text-sm text-stone-600">保留 NFT 後隨時可申請：燒 / 鎖 NFT → 填收件資料 → 付運費 + 保險（約 20–50 美元）→ 倉庫按證書編號出貨（PSA / CGC 原殼）→ 7–14 天寄達。小卡運費可能高於卡價，不鼓勵兌換。</p>
        </Glass>
        <Glass className="p-4">
          <div className="font-bold mb-1">各鏈 Gas 與支付</div>
          {CHAINS.map((c) => (
            <div key={c.id} className="flex justify-between text-sm py-1 border-b border-white/50 last:border-0">
              <span>{c.name}</span>
              <span className="text-stone-500">{c.payToken} · Gas 用 {c.gas}{c.live ? '' : ' · 即將上線'}</span>
            </div>
          ))}
          <p className="text-xs text-stone-500 mt-2">計價統一用 USDT，但每條鏈的 USDT 是不同資產，餘額不互通、禁止加總顯示。</p>
        </Glass>
        <Glass className="p-4">
          <div className="font-bold mb-1">常見問題</div>
          <div className="text-sm text-stone-600 space-y-2">
            <p><b>Q：試玩幣能換真錢嗎？</b><br />A：不能。試玩幣與正式模式完全隔離，輸光可一鍵重置回 1,000。</p>
            <p><b>Q：贏到的卡真的能存進幣安錢包嗎？</b><br />A：正式版可以。保留滿 72 小時後，NFT（BSC 上 ERC-721）轉入你的錢包收藏品區；USDT 賣回則回到同一條鏈同一錢包。</p>
          </div>
        </Glass>
      </div>
    </div>
  );
}
