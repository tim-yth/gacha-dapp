import { useEffect, useRef, useState } from 'react';
import { fmtMoney, fmtMult } from '../format';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { plinkoTable } from '../data';
import { sfx } from '../sound';

type Risk = 'low' | 'med' | 'high';
type Rows = 8 | 12 | 16;

const ROWS: Rows[] = [8, 12, 16];
const RISKS: { id: Risk; label: string }[] = [
  { id: 'low', label: '低' },
  { id: 'med', label: '中' },
  { id: 'high', label: '高' },
];

/** 彈珠台：球沿釘子一格格下墜（不是亂飛），每格左/右有物理路徑，
 *  碰到的釘子閃一下、落格脈衝一次。落格倍率表以二項分布校準，期望值約 0.99x。
 *  （原 16 排表只有 16 格、17 個落點會溢出，已補齊為 17 格。） */
export default function Plinko() {
  const { connected, balance, openPack, soundOn } = useStore();
  const [amount, setAmount] = useState(10);
  const [rows, setRows] = useState<Rows>(12);
  const [risk, setRisk] = useState<Risk>('med');
  const [falling, setFalling] = useState(false);
  const [ball, setBall] = useState<{ row: number; pos: number } | null>(null);
  const [hitPeg, setHitPeg] = useState<{ row: number; idx: number } | null>(null);
  const [lastSlot, setLastSlot] = useState<number | null>(null);
  const [msg, setMsg] = useState('');

  const table = plinkoTable(rows, risk);
  const dropTimer = useRef<number | null>(null);

  useEffect(() => () => { if (dropTimer.current) window.clearInterval(dropTimer.current); }, []);

  if (!connected) {
    return (
      <div>
        <PageHeader title="彈珠掉落" sub="選風險與排數，看球落哪格" />
        <NeedWallet />
      </div>
    );
  }
  const play = (n: Parameters<typeof sfx>[0]) => { if (soundOn) sfx(n); };

  function drop() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    if (falling) return;
    play('click');
    // 預先算整條路徑：每排向左或向右一格，pos = 右移次數
    const p: number[] = [0];
    let pos = 0;
    for (let r = 0; r < rows; r++) {
      if (Math.random() < 0.5) pos++;
      p.push(pos);
    }
    setBall({ row: 0, pos: 0 });
    setFalling(true);
    setLastSlot(null);
    let step = 0;
    dropTimer.current = window.setInterval(() => {
      step++;
      if (step > rows) {
        if (dropTimer.current) window.clearInterval(dropTimer.current);
        setFalling(false);
        const slot = p[rows];
        const m = table[slot];
        setLastSlot(slot);
        const back = Math.round(amount * m * 100) / 100;
        const win = m >= 1;
        play(win ? 'win' : 'lose');
        setMsg('球落在 ' + fmtMult(m) + ' 格，回購 ' + fmtMoney(back) + ' USDT，正在開卡盒…');
        window.setTimeout(() => openPack('彈珠掉落', amount, m, '落格 ' + m + 'x'), 600);
        return;
      }
      setBall({ row: step, pos: p[step] });
      // 命中釘子：該排第 pos 顆釘子閃一下 + 彈珠音
      setHitPeg({ row: step - 1, idx: p[step] });
      play('ping');
      window.setTimeout(() => setHitPeg(null), 140);
    }, 110);
  }

  // 釘子座標：row r 有 r+3 顆釘，間距隨排數縮小；球 x 由路徑決定
  const gap = rows === 8 ? 34 : rows === 12 ? 26 : 20;
  const rowGap = rows === 8 ? 15 : rows === 12 ? 10.5 : 8.5;
  const ballX = (r: number, pos: number) => 160 + (pos - r / 2) * gap;
  const ballY = (r: number) => 18 + r * rowGap;

  return (
    <div className="game">
      <PageHeader title="彈珠掉落" sub="落格幾倍，回購就是下注 × 幾倍" />
      <div className="game-stage">
        <div className="plinko-board">
          <svg viewBox="0 0 320 190" className="plinko-svg" aria-hidden="true">
            {Array.from({ length: rows }).map((_, r) =>
              Array.from({ length: r + 3 }).map((_, i) => (
                <circle
                  key={r + '-' + i}
                  cx={160 + (i - (r + 2) / 2) * gap}
                  cy={18 + r * rowGap}
                  r="3"
                  fill={hitPeg && hitPeg.row === r && hitPeg.idx === i ? '#F6E9C6' : 'rgba(232,200,120,0.45)'}
                  className="plinko-peg"
                />
              )),
            )}
          </svg>
          {/* 星匣彈珠：金色珠 + 星紋 */}
          {ball ? (
            <div
              className="plinko-ball"
              style={{ left: ballX(ball.row, ball.pos) + 'px', top: ballY(ball.row) + 'px' }}
            >
              <span className="plinko-ball-star" />
            </div>
          ) : null}
          <div className="plinko-slots">
            {table.map((m, i) => (
              <span
                key={i}
                className="plinko-slot"
                data-active={lastSlot === i}
                style={{ fontSize: rows === 16 ? 8 : rows === 12 ? 9 : 11 }}
              >
                {m >= 10 ? m.toFixed(1) : m}x
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      <div className="action-bar glass-strong">
        <div className="flex justify-between gap-2">
          <div style={{ flex: 1 }}>
            <div className="t-caption" style={{ color: 'var(--color-mist)' }}>排數</div>
            <div className="seg" role="tablist" aria-label="排數">
              {ROWS.map((r) => (
                <button key={r} role="tab" aria-selected={rows === r} onClick={() => { play('click'); setRows(r); }}>{r}</button>
              ))}
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <div className="t-caption" style={{ color: 'var(--color-mist)' }}>風險</div>
            <div className="seg" role="tablist" aria-label="風險">
              {RISKS.map((r) => (
                <button key={r.id} role="tab" aria-selected={risk === r.id} onClick={() => { play('click'); setRisk(r.id); }}>{r.label}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
        <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
        <Btn className="w-full" onClick={drop} disabled={falling || balance < amount}>
          {falling ? '掉落中…' : '投一顆彈珠 · ' + fmtMoney(amount) + ' USDT'}
        </Btn>
        <p className="t-sub" style={{ fontSize: 12 }}>落格倍率愈高、落中機率愈低</p>
        <p className="t-sub" style={{ fontSize: 12 }}>RTP 98.80%–99.08% · 莊家優勢 0.92%–1.20%（依排數與風險）</p>
      </div>
    </div>
  );
}
