import { useEffect, useRef, useState } from 'react';
import { fmtMoney, fmtMult } from '../format';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { crashPoint } from '../data';
import { sfx } from '../sound';

/** 火箭開箱：爆點分布 P(爆點 > x) = 0.99 / x（上限 20x），任意時刻領取期望值都是 0.99x。
 *  火箭沿倍率曲線上升（有尾焰、煙霧軌跡），爆掉時爆炸，領取時收尾。
 *
 *  結算必須是原子性的：領取 / 爆掉只能結算一次、立即結算。
 *  舊版 bug：cashOut 只把狀態改成 done，真正的 openPack 卻延遲 500ms，
 *  且沒有 settled 守衛、timer.current 也沒有清成 null。500ms 空窗期內
 *  使用者可以點「再開一局」開新局（舊的 openPack 隨後還是會扣款），
 *  或在 React 還沒 re-render 前連點兩次，同一局被扣兩次；
 *  爆點 tick 和領取點在同一個 100ms 視窗內也可能各排一次 openPack。
 *  修正：用 settledRef 當唯一結算鎖，領取用 multRef.current（最新倍率，
 *  不是可能落後一個 render 的 state），結算立即呼叫 openPack，不再延遲。 */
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
  const statusRef = useRef<'idle' | 'flying' | 'done'>('idle');
  const settledRef = useRef(false);

  function stopTimer() {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }

  useEffect(() => () => { stopTimer(); }, []);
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
    if (statusRef.current === 'flying') return;
    stopTimer();
    settledRef.current = false;
    cpRef.current = crashPoint();
    multRef.current = 1;
    setMult(1);
    statusRef.current = 'flying';
    setStatus('flying');
    setExploded(false);
    setMsg('火箭升空！');
    play('rocket');
    timer.current = window.setInterval(() => {
      if (settledRef.current) { stopTimer(); return; }
      const next = Math.round((multRef.current * 1.05 + 0.01) * 100) / 100;
      multRef.current = next;
      setMult(next);
      if (next >= cpRef.current) {
        // 爆掉：先上鎖再結算，避免同視窗內的領取也排一次 openPack。
        settledRef.current = true;
        stopTimer();
        statusRef.current = 'done';
        setStatus('done');
        setExploded(true);
        play('crash');
        setMsg('火箭在 ' + cpRef.current.toFixed(2) + 'x 爆掉了，沒領取，回購 0 USDT。');
        openPack('火箭開箱', amount, 0, '爆點 ' + cpRef.current.toFixed(2) + 'x，未領取');
      }
    }, 100);
  }

  function cashOut() {
    // 第一道防線：不是飛行中，或已經結算過，直接忽略（連點也只算一次）。
    if (statusRef.current !== 'flying' || settledRef.current) return;
    settledRef.current = true;
    stopTimer();
    statusRef.current = 'done';
    setStatus('done');
    play('cashout');
    // 用 multRef.current，不用 state 的 mult：state 可能落後一個 render，
    // 且點下去當下 interval 可能正好又推了一個 tick。
    const m = multRef.current;
    const back = Math.round(amount * m * 100) / 100;
    setMsg('在 ' + fmtMult(m) + ' 領取！回購 ' + fmtMoney(back) + ' USDT，正在開卡盒…');
    // 立即結算，不再 setTimeout 500ms：空窗期就是「點了沒反應、
    // 以為沒點到又點一次、甚至點到再開一局」的原因。
    openPack('火箭開箱', amount, m, m.toFixed(2) + 'x 領取');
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
          <p className="t-sub" style={{ fontSize: 12 }}>RTP 99.00% · 莊家優勢 1.00%</p>
        </div>
      ) : (
        <div className="action-bar glass-strong">
          <Btn className="w-full" onClick={cashOut}>領取 {fmtMult(mult)} 開箱</Btn>
        </div>
      )}
    </div>
  );
}
