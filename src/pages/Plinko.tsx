import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, Glass, NeedWallet, PageHeader } from '../components/ui';
import type { Rarity } from '../data';

const ROWS_OPTS = [8, 12, 16];
const MULTS: Record<number, number[]> = {
  8: [5.5, 2, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 2, 5.5],
  12: [10, 3, 1.6, 1.2, 1, 0.5, 0.3, 0.5, 1, 1.2, 1.6, 3, 10],
  16: [16, 5, 2, 1.4, 1.1, 1, 0.5, 0.3, 0.3, 0.5, 1, 1.1, 1.4, 2, 5, 16],
};

export default function Plinko() {
  const { connected, balance, openPack } = useStore();
  const [amount, setAmount] = useState(10);
  const [rows, setRows] = useState(12);
  const [risk, setRisk] = useState<'low' | 'med' | 'high'>('med');
  const [slot, setSlot] = useState<number | null>(null);
  const [dropping, setDropping] = useState(false);
  const [msg, setMsg] = useState('');

  if (!connected) {
    return (
      <div>
        <PageHeader title="彈珠掉落" sub="選風險與排數，看球落哪格" />
        <NeedWallet />
      </div>
    );
  }

  const slots = MULTS[rows];
  const riskScale = risk === 'low' ? 0.7 : risk === 'high' ? 1.4 : 1;

  function drop() {
    if (balance < amount || dropping) return;
    setDropping(true);
    setSlot(null);
    let pos = 0;
    let step = 0;
    const t = window.setInterval(() => {
      pos += Math.random() < 0.5 ? 0 : 1;
      setSlot(Math.min(pos, slots.length - 1));
      step++;
      if (step >= rows) {
        window.clearInterval(t);
        setDropping(false);
        const s = Math.min(pos, slots.length - 1);
        const m = Math.round(slots[s] * riskScale * 100) / 100;
        let tier: Rarity;
        let result: string;
        if (m >= 10) { tier = 'UR'; result = '落格 ' + m + 'x → 大獎池'; }
        else if (m >= 3) { tier = 'SSR'; result = '落格 ' + m + 'x → 雙倍池'; }
        else if (m >= 1.5) { tier = 'SR'; result = '落格 ' + m + 'x → 平手池'; }
        else if (m >= 1) { tier = 'R'; result = '落格 ' + m + 'x → 稀有池'; }
        else { tier = 'N'; result = '落格 ' + m + 'x → 普通池'; }
        setMsg('球落在第 ' + (s + 1) + ' 格，' + result);
        window.setTimeout(() => openPack('彈珠掉落', amount, tier, result), 500);
      }
    }, 90);
  }

  return (
    <div>
      <PageHeader title="彈珠掉落" sub={`餘額 ${balance} 試玩幣 · 中央低、兩側高`} />
      <Glass className="p-4 mb-3">
        <div className="flex justify-center mb-3">
          <div className="text-4xl">{dropping ? '🔮' : '⚪'}</div>
        </div>
        <div className="flex gap-1 justify-center">
          {slots.map((m, i) => (
            <div
              key={i}
              className={`flex-1 text-center rounded-lg py-2 text-[11px] font-bold transition-all ${
                slot === i ? 'bg-amber-400 text-white scale-110' : m >= 3 ? 'bg-amber-100 text-amber-700' : m >= 1 ? 'bg-white/70 text-stone-600' : 'bg-stone-200/70 text-stone-500'
              }`}
            >
              {Math.round(m * riskScale * 100) / 100}x
            </div>
          ))}
        </div>
        <div className="text-center text-xs text-stone-500 mt-2">球路徑由種子決定；正式版用 VRF 種子，落格倍率開局前公開。</div>
      </Glass>
      {msg ? <div className="glass rounded-2xl px-4 py-3 text-sm mb-3">{msg}</div> : null}
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <div className="text-xs font-bold text-stone-500 mb-2">排數</div>
          <div className="flex gap-2">
            {ROWS_OPTS.map((r) => (
              <button key={r} onClick={() => setRows(r)} className={`rounded-2xl px-3 py-2 text-sm font-bold flex-1 ${rows === r ? 'btn-primary text-white' : 'glass text-stone-700'}`}>{r} 排</button>
            ))}
          </div>
        </div>
        <div>
          <div className="text-xs font-bold text-stone-500 mb-2">風險</div>
          <div className="flex gap-2">
            {(['low', 'med', 'high'] as const).map((r) => (
              <button key={r} onClick={() => setRisk(r)} className={`rounded-2xl px-3 py-2 text-sm font-bold flex-1 ${risk === r ? 'btn-primary text-white' : 'glass text-stone-700'}`}>
                {r === 'low' ? '低' : r === 'med' ? '中' : '高'}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="text-xs font-bold text-stone-500 mb-2">開局金額</div>
      <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
      <Btn className="w-full mt-3" onClick={drop} disabled={dropping || balance < amount}>
        {dropping ? '彈珠掉落中…' : '投球 · ' + amount + ' 試玩幣'}
      </Btn>
    </div>
  );
}
