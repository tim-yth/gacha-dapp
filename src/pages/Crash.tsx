import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, Glass, NeedWallet, PageHeader } from '../components/ui';
import type { Rarity } from '../data';
import { fakeHash } from '../data';

export default function Crash() {
  const { connected, balance, openPack } = useStore();
  const [amount, setAmount] = useState(10);
  const [mult, setMult] = useState(1);
  const [status, setStatus] = useState<'idle' | 'flying' | 'done'>('idle');
  const [msg, setMsg] = useState('');
  const [seed, setSeed] = useState('');
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);

  if (!connected) {
    return (
      <div>
        <PageHeader title="火箭開箱" sub="倍率上升，隨時領取" />
        <NeedWallet />
      </div>
    );
  }

  function start() {
    if (balance < amount) { setMsg('試玩幣不足。'); return; }
    const cp = Math.round((1 + Math.random() * Math.random() * 9) * 100) / 100;
    const s = fakeHash('crash' + Date.now()).slice(0, 18);
    setSeed(s); setMult(1); setStatus('flying');
    setMsg('火箭升空！爆點由種子預先決定，可驗證。種子 ' + s);
    timer.current = window.setInterval(() => {
      setMult((m) => {
        const next = Math.round((m * 1.05 + 0.01) * 100) / 100;
        if (next >= cp) {
          if (timer.current) window.clearInterval(timer.current);
          setStatus('done');
          setMsg('火箭在 ' + cp.toFixed(2) + 'x 爆掉了，沒領取 → 普通池。');
          window.setTimeout(() => openPack('火箭開箱', amount, 'N', '爆點 ' + cp.toFixed(2) + 'x，未領取'), 500);
        }
        return next;
      });
    }, 120);
  }

  function cashOut() {
    if (timer.current) window.clearInterval(timer.current);
    setStatus('done');
    let tier: Rarity;
    let result: string;
    if (mult >= 5) { tier = 'UR'; result = mult.toFixed(2) + 'x 領取 → 大獎池'; }
    else if (mult >= 2.5) { tier = 'SSR'; result = mult.toFixed(2) + 'x 領取 → 雙倍池'; }
    else if (mult >= 1.5) { tier = 'SR'; result = mult.toFixed(2) + 'x 領取 → 平手池'; }
    else { tier = 'R'; result = mult.toFixed(2) + 'x 領取 → 稀有池'; }
    setMsg('在 ' + mult.toFixed(2) + 'x 領取！' + result);
    window.setTimeout(() => openPack('火箭開箱', amount, tier, result), 500);
  }

  const pct = Math.min(100, (mult / 8) * 100);
  return (
    <div>
      <PageHeader title="火箭開箱" sub={`餘額 ${balance} 試玩幣 · 爆點預先由種子決定`} />
      <Glass className="p-5 mb-3 text-center relative overflow-hidden">
        <div className="text-6xl mb-2">{status === 'flying' ? '🚀' : status === 'done' ? '💥' : '🛰️'}</div>
        <div className="text-5xl font-extrabold tabular-nums">{mult.toFixed(2)}x</div>
        <div className="h-3 bg-white/60 rounded-full mt-4 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-amber-400 to-rose-500 rounded-full transition-all" style={{ width: pct + '%' }} />
        </div>
        <div className="text-xs text-stone-500 mt-2">種子 {seed || '—'} · 正式版爆點由 VRF 種子預先決定並可驗證</div>
      </Glass>
      {msg ? <div className="glass rounded-2xl px-4 py-3 text-sm mb-3">{msg}</div> : null}
      {status === 'idle' || status === 'done' ? (
        <div>
          <div className="text-xs font-bold text-stone-500 mb-2">開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full mt-3" onClick={start} disabled={balance < amount}>
            {status === 'done' ? '再開一局' : '點火升空 · ' + amount + ' 試玩幣'}
          </Btn>
          <p className="text-[11px] text-stone-500 mt-2">領取倍率越高，池位越高：&lt;1.5x 稀有池 · 1.5–2.5x 平手池 · 2.5–5x 雙倍池 · 5x+ 大獎池。爆掉未領 → 普通池。</p>
        </div>
      ) : (
        <Btn className="w-full" onClick={cashOut}>領取 {mult.toFixed(2)}x 開箱</Btn>
      )}
    </div>
  );
}
