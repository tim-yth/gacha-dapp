import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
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
  const [step, setStep] = useState(0);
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
    setStep(0);
    let pos = 0;
    let s = 0;
    const t = window.setInterval(() => {
      pos += Math.random() < 0.5 ? 0 : 1;
      s++;
      setSlot(Math.min(pos, slots.length - 1));
      setStep(s);
      if (s >= rows) {
        window.clearInterval(t);
        setDropping(false);
        const fin = Math.min(pos, slots.length - 1);
        const m = Math.round(slots[fin] * riskScale * 100) / 100;
        let tier: Rarity;
        let result: string;
        if (m >= 10) { tier = 'UR'; result = '落格 ' + m + 'x → 大獎池'; }
        else if (m >= 3) { tier = 'SSR'; result = '落格 ' + m + 'x → 雙倍池'; }
        else if (m >= 1.5) { tier = 'SR'; result = '落格 ' + m + 'x → 平手池'; }
        else if (m >= 1) { tier = 'R'; result = '落格 ' + m + 'x → 稀有池'; }
        else { tier = 'N'; result = '落格 ' + m + 'x → 普通池'; }
        setMsg('球落在第 ' + (fin + 1) + ' 格，' + result);
        window.setTimeout(() => openPack('彈珠掉落', amount, tier, result), 500);
      }
    }, 90);
  }

  const ballLeft = slot === null ? 50 : (slot / (slots.length - 1)) * 100;
  const ballTop = dropping || slot !== null ? Math.min(100, (step / rows) * 100) : 0;

  return (
    <div className="game">
      <PageHeader title="彈珠掉落" sub={`餘額 ${balance} USDT · 中央低、兩側高`} />
      <div className="game-stage" style={{ justifyContent: 'flex-start' }}>
        <div style={{ position: 'relative', height: 150 }}>
          {Array.from({ length: rows }, (_, r) => (
            <div key={r} style={{ display: 'flex', justifyContent: 'center', gap: 14, height: 150 / rows }}>
              {Array.from({ length: r + 3 }, (_, i) => (
                <span key={i} className="peg" style={{ width: 4, height: 4, borderRadius: '50%', background: 'rgba(242,240,232,0.25)', alignSelf: 'center' }} />
              ))}
            </div>
          ))}
          <div
            className="plinko-ball-x"
            style={{ position: 'absolute', top: 0, left: ballLeft + '%', transform: 'translateX(-50%)' }}
          >
            <div className="plinko-ball-y" style={{ transform: `translateY(${(ballTop / 100) * 138}px)` }}>
              <span style={{ display: 'block', width: 14, height: 14, borderRadius: '50%', background: 'var(--color-gold-300)', boxShadow: '0 0 12px rgba(232,200,120,0.7)' }} />
            </div>
          </div>
        </div>
        <div className="flex gap-1 mt-2">
          {slots.map((m, i) => (
            <div
              key={i}
              className="plinko-slot flex-1 text-center py-2 t-num"
              data-hit={slot === i && !dropping}
              style={{
                fontSize: 11,
                fontWeight: 700,
                borderRadius: 8,
                background: slot === i && !dropping ? 'var(--color-gold-500)' : m >= 3 ? 'rgba(232,200,120,0.14)' : m >= 1 ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.03)',
                color: slot === i && !dropping ? '#17120a' : m >= 3 ? 'var(--color-gold-300)' : 'var(--color-mist)',
              }}
            >
              {Math.round(m * riskScale * 100) / 100}x
            </div>
          ))}
        </div>
      </div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      <div className="action-bar glass-strong">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="t-caption" style={{ color: 'var(--color-mist)', marginBottom: 6 }}>排數</div>
            <div className="flex gap-2">
              {ROWS_OPTS.map((r) => (
                <button key={r} onClick={() => setRows(r)} aria-pressed={rows === r} className="chip flex-1 t-num">{r} 排</button>
              ))}
            </div>
          </div>
          <div>
            <div className="t-caption" style={{ color: 'var(--color-mist)', marginBottom: 6 }}>風險</div>
            <div className="flex gap-2">
              {(['low', 'med', 'high'] as const).map((r) => (
                <button key={r} onClick={() => setRisk(r)} aria-pressed={risk === r} className="chip flex-1">
                  {r === 'low' ? '低' : r === 'med' ? '中' : '高'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
        <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
        <Btn className="w-full" onClick={drop} disabled={dropping || balance < amount}>
          {dropping ? '彈珠掉落中…' : '投球 · ' + amount + ' USDT'}
        </Btn>
      </div>
    </div>
  );
}
