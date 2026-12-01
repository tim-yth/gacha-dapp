import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { Icon } from '../components/icons';
import type { Rarity } from '../data';

export default function Crash() {
  const { connected, balance, openPack } = useStore();
  const [amount, setAmount] = useState(10);
  const [mult, setMult] = useState(1);
  const [status, setStatus] = useState<'idle' | 'flying' | 'done'>('idle');
  const [msg, setMsg] = useState('');
  const timer = useRef<number | null>(null);
  const histRef = useRef<number[]>([1]);

  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);
  useEffect(() => {
    if (status === 'flying') histRef.current = [...histRef.current.slice(-119), mult];
    if (status === 'idle') histRef.current = [1];
  }, [mult, status]);

  if (!connected) {
    return (
      <div>
        <PageHeader title="火箭開箱" sub="倍率上升，隨時領取" />
        <NeedWallet />
      </div>
    );
  }

  function start() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    const cp = Math.round((1 + Math.random() * Math.random() * 9) * 100) / 100;
    setMult(1); setStatus('flying');
    setMsg('火箭升空！');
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

  const pts = histRef.current;
  const path = pts.map((m, i) => {
    const x = (i / Math.max(1, pts.length - 1)) * 320;
    const y = 150 - (Math.min(m, 8) / 8) * 140;
    return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
  }).join(' ');
  const lastX = pts.length > 1 ? ((pts.length - 1) / Math.max(1, pts.length - 1)) * 320 : 0;
  const lastY = 150 - (Math.min(mult, 8) / 8) * 140;

  return (
    <div className="game">
      <PageHeader title="火箭開箱" sub={`餘額 ${balance} USDT`} />
      <div className="game-stage">
        <div className="flex items-center justify-center gap-2 mb-2" style={{ color: status === 'flying' ? 'var(--color-gold-300)' : 'var(--color-mist)' }}>
          <Icon name="rocket" size={22} />
          <span className="t-sub">{status === 'flying' ? '飛行中' : status === 'done' ? '已結束' : '待命'}</span>
        </div>
        <div className="t-hero-num t-num text-center" style={{ color: status === 'flying' ? 'var(--color-gold-300)' : undefined }}>{mult.toFixed(2)}x</div>
        <svg viewBox="0 0 320 160" className="w-full mt-4" style={{ height: 160 }} aria-hidden="true">
          <path d={path} fill="none" stroke={status === 'done' ? '#E0806F' : '#D4A437'} strokeWidth="2.5" strokeLinecap="round" className="crash-path" />
          <circle cx={lastX} cy={lastY} r="5" fill="#F6E9C6" />
          <circle cx={lastX} cy={lastY} r="10" fill="none" stroke="rgba(232,200,120,0.4)" />
        </svg>
      </div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      {status === 'idle' || status === 'done' ? (
        <div className="action-bar glass-strong">
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full" onClick={start} disabled={balance < amount}>
            {status === 'done' ? '再開一局' : '點火升空 · ' + amount + ' USDT'}
          </Btn>
          <p className="t-sub" style={{ fontSize: 12 }}>領取越高池位越高：&lt;1.5x 稀有池 · 1.5–2.5x 平手池 · 2.5–5x 雙倍池 · 5x+ 大獎池</p>
        </div>
      ) : (
        <div className="action-bar glass-strong">
          <Btn className="w-full" onClick={cashOut}>領取 {mult.toFixed(2)}x 開箱</Btn>
        </div>
      )}
    </div>
  );
}
