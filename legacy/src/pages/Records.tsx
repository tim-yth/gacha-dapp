import { useStore } from '../store';
import { fmtMoney } from '../format';
import { Glass, PageHeader } from '../components/ui';
import { Icon } from '../components/icons';

export default function Records() {
  const { records } = useStore();
  return (
    <div>
      <PageHeader title="開局紀錄" sub="你的每一局結果" />
      {records.length === 0 ? (
        <Glass className="p-6 text-center">
          <span className="icon-tile" style={{ margin: '0 auto 12px' }}><Icon name="history" size={22} /></span>
          <div className="font-bold">還沒有紀錄</div>
          <p className="text-sm text-mist mt-1">玩一局後，這裡會出現你的開局紀錄。</p>
        </Glass>
      ) : (
        <div className="space-y-2">
          {records.map((r) => (
            <Glass key={r.id} className="p-4">
              <div className="w-full text-left">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm">{r.game} · {r.cardName}</span>
                  <span className="text-xs text-mist">{new Date(r.time).toLocaleString('zh-TW')}</span>
                </div>
                <div className="text-xs text-mist mt-1">
                  {r.result} · 開局 {fmtMoney(r.amount)} USDT · 回購 {fmtMoney(r.buyback)} USDT
                </div>
              </div>
            </Glass>
          ))}
        </div>
      )}
      <Glass className="p-4 mt-4">
        <div className="font-bold mb-1">全站最新開卡</div>
        <div className="text-sm text-mist space-y-1">
          <div>0x8f2a… 開出 UR 晨曦龍 · 回購 100</div>
          <div>0x3b91… 開出 SSR 金曜獅 · 回購 20</div>
          <div>0x71cd… 開出 SR 霜月兔 · 回購 10</div>
          <div>0xaa04… 開出 N 雲朵羊 · 回購 0</div>
        </div>
      </Glass>
    </div>
  );
}
