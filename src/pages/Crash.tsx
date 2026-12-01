import { useEffect, useRef, useState } from 'react';
import { fmtMoney, fmtMult } from '../format';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { crashPoint } from '../data';
import { sfx } from '../sound';

/** 火箭開箱：爆點分布 P(爆點 > x) = 0.90 / x（上限 20x），任意時刻領取期望值都是 0.90x。
 *  火箭沿倍率曲線上升（有尾焰、煙霧軌跡），爆掉時爆炸，領取時收尾。 */
export default function Crash() {
  const { connected, balance, openPack, soundOn } = useStore();
  const [amount, setAmount] = useState(10);
  const [mult, setMult] = useState(1);
  const [status, setStatus] = useState<'idle' | 'flying' | 'done'>('idle');
  const [msg, setMsg] = useState('');
  const [exploded, setExploded] = useState(false);
  const timer = useRef<number | null>(null);
  const histRef = useRef<number[]>([1]);
  const cpRef = useRef(2);
  const multRef = useRef(1);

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
  const play = (n: Parameters<typeof sfx>[0]) => { if (soundOn) sfx(n); };

  function start() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    cpRef.current = crashPoint();
    multRef.current = 1;
    setMult(1); setStatus('flying'); setExploded(false);
    setMsg('火箭升空！');
    play('rocket');
    timer.current = window.setInterval(() => {
      const next = Math.round((multRef.current * 1.05 + 0.01) * 100) / 100;
      multRef.current = next;
      setMult(next);
      if (next >= cpRef.current) {
        if (timer.current) window.clearInterval(timer.current);
        setStatus('done');
        setExploded(true);
        play('crash');
        setMsg('火箭在 ' + cpRef.current.toFixed(2) + 'x 爆掉了，沒領取，回購 0 USDT。');
        window.setTimeout(() => openPack('火箭開箱', amount, 0, '爆點 ' + cpRef.current.toFixed(2) + 'x，未領取'), 600);
      }
    }, 100);
  }

  function cashOut() {
    if (timer.current) window.clearInterval(timer.current);
    setStatus('done');
    play('cashout');
    const m = mult;
    const back = Math.round(amount * m * 100) / 100;
    setMsg('在 ' + fmtMult(m) + ' 領取！回購 ' + fmtMoney(back) + ' USDT，正在開卡盒…');
    window.setTimeout(() => openPack('火箭開箱', amount, m, m.toFixed(2) + 'x 領取'), 500);
  }

  const pts = histRef.current;
  const path = pts.map((m, i) => {
    const x = (i / Math.max(1, pts.length - 1)) * 320;
    const y = 150 - (Math.min(m, 8) / 8) * 140;
    return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
  }).join(' ');
  // 火箭位置：沿曲線走，x 由局數推進，y 由倍率決定
  const rx = Math.min(280, 20 + (pts.length - 1) * 2.4);
  const ry = 150 - (Math.min(mult, 8) / 8) * 140;
  const tilt = status === 'flying' ? -24 - Math.min(36, mult * 2) : 0;

  return (
    <div className="game">
      <PageHeader title="火箭開箱" sub="倍率上升，隨時領取 · 爆點隨機" />
      <div className="game-stage">
        <div className="t-hero-num t-num text-center" style={{ color: status === 'flying' ? 'var(--color-gold-300)' : exploded ? '#E0806F' : undefined }}>
          {mult.toFixed(2)}x
        </div>
        <div className="crash-sky">
          <svg viewBox="0 0 320 160" className="w-full" style={{ height: 160 }} aria-hidden="true">
            <defs>
              <linearGradient id="crashArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="rgba(232,200,120,0.22)" />
                <stop offset="1" stopColor="rgba(232,200,120,0)" />
              </linearGradient>
            </defs>
            <path d={path + ' L ' + (pts.length > 1 ? ((pts.length - 1) / Math.max(1, pts.length - 1)) * 320 : 0).toFixed(1) + ' 160 L 0 160 Z'} fill="url(#crashArea)" />
            <path d={path} fill="none" stroke={exploded ? '#E0806F' : '#D4A437'} strokeWidth="2.5" strokeLinecap="round" className="crash-path" />
          </svg>
          {/* 星匣火箭：船身 + 觀景窗 + 尾焰，沿曲線上升 */}
          <div
            className="rocket"
            data-flying={status === 'flying'}
            data-crashed={exploded}
            style={{ left: rx + 'px', top: ry + 'px', transform: `translate(-50%, -50%) rotate(${tilt}deg)` }}
          >
            {exploded ? (
              <span className="rocket-boom" aria-hidden="true" />
            ) : (
              <>
                <svg viewBox="0 0 40 56" width="34" height="48" aria-hidden="true">
                  <path d="M20 2 C28 10 32 20 32 30 L32 38 L8 38 L8 30 C8 20 12 10 20 2 Z" fill="#F2F0E8" stroke="#D4A437" strokeWidth="1.5" />
                  <circle cx="20" cy="22" r="5" fill="#10142A" stroke="#D4A437" strokeWidth="1.5" />
                  <path d="M8 34 L2 44 L8 42 Z M32 34 L38 44 L32 42 Z" fill="#E8C878" />
                  <path d="M14 38 L20 52 L26 38 Z" fill="#E8C878" className="rocket-flame" />
                  <path d="M17 38 L20 46 L23 38 Z" fill="#F6E9C6" className="rocket-flame-core" />
                </svg>
                <span className="rocket-smoke" />
              </>
            )}
          </div>
          <div className="t-sub text-center mt-1">{status === 'flying' ? '飛行中 · 爆點隨機，隨時領取' : status === 'done' ? (exploded ? '已爆炸' : '已領取') : '待命 · 點火後倍率開始上升'}</div>
        </div>
      </div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      {status === 'idle' || status === 'done' ? (
        <div className="action-bar glass-strong">
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full" onClick={() => { play('click'); start(); }} disabled={balance < amount}>
            {status === 'done' ? '再開一局' : '點火升空 · ' + fmtMoney(amount) + ' USDT'}
          </Btn>
          <p className="t-sub" style={{ fontSize: 12 }}>領取幾倍，回購就是下注 × 幾倍</p>
          <p className="t-sub" style={{ fontSize: 12 }}>RTP 90.00% · 莊家優勢 10.00%</p>
        </div>
      ) : (
        <div className="action-bar glass-strong">
          <Btn className="w-full" onClick={cashOut}>領取 {fmtMult(mult)} 開箱</Btn>
        </div>
      )}
    </div>
  );
}
