import { useState } from 'react';
import { fmtMoney, fmtMult } from '../format';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { sfx } from '../sound';

/** 星匣骰子：六面點數骰（自畫點陣），不再顯示數字面。
 *  達標倍率 = 0.99 ÷ 勝率，期望值約 0.99x（勝率 10%–90% 實測 0.9860x–0.9944x，
 *  倍率四捨五入到 2 位所致）；沒達標回購 0。 */
const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[30, 30], [70, 70]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[30, 30], [70, 30], [30, 70], [70, 70]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[30, 28], [70, 28], [30, 50], [70, 50], [30, 72], [70, 72]],
};

function DieFace({ value }: { value: number }) {
  return (
    <svg viewBox="0 0 100 100" className="die-pips" aria-hidden="true">
      {PIPS[value].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="9" fill="#F2F0E8" />
      ))}
    </svg>
  );
}

export default function Dice() {
  const { connected, balance, openPack, soundOn } = useStore();
  const [amount, setAmount] = useState(10);
  const [chance, setChance] = useState(50);
  const [rolling, setRolling] = useState(false);
  const [roll, setRoll] = useState<number | null>(null);
  const [dieFace, setDieFace] = useState(3);
  const [msg, setMsg] = useState('');

  if (!connected) {
    return (
      <div>
        <PageHeader title="骰子寶箱" sub="滑桿選勝率，擲骰定寶箱" />
        <NeedWallet />
      </div>
    );
  }

  const payout = Math.round((0.99 / (chance / 100)) * 100) / 100;
  const play = (n: Parameters<typeof sfx>[0]) => { if (soundOn) sfx(n); };

  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('dice');
    setRolling(true);
    setRoll(null);
    let n = 0;
    const t = window.setInterval(() => {
      setRoll(Math.floor(Math.random() * 100));
      setDieFace(Math.floor(Math.random() * 6) + 1);
      n++;
      if (n > 10) {
        window.clearInterval(t);
        const r = Math.floor(Math.random() * 100);
        setRoll(r);
        setDieFace((r % 6) + 1);
        setRolling(false);
        const win = r < chance;
        if (!win) {
          play('lose');
          setMsg('擲出 ' + r + '，未達標（要小於 ' + chance + '），回購 0 USDT。');
          window.setTimeout(() => openPack('骰子寶箱', amount, 0, '擲出 ' + r + '，未達標'), 500);
        } else {
          play('win');
          const back = Math.round(amount * payout * 100) / 100;
          setMsg('擲出 ' + r + '，達標！回購倍率 ' + fmtMult(payout) + '，回購 ' + fmtMoney(back) + ' USDT。');
          window.setTimeout(() => openPack('骰子寶箱', amount, payout, '擲出 ' + r + '，達標 ' + payout + 'x'), 500);
        }
      }
    }, 70);
  }

  return (
    <div className="game">
      <PageHeader title="骰子寶箱" sub="擲出小於目標點數即達標" />
      <div className="game-stage">
        <div className="die-scene">
          <div className="die" data-rolling={rolling}>
            <div className="die-face"><DieFace value={dieFace} /></div>
            <div className="die-face"><DieFace value={((dieFace + 1) % 6) + 1} /></div>
            <div className="die-face"><DieFace value={((dieFace + 2) % 6) + 1} /></div>
            <div className="die-face"><DieFace value={((dieFace + 3) % 6) + 1} /></div>
            <div className="die-face"><DieFace value={((dieFace + 4) % 6) + 1} /></div>
            <div className="die-face"><DieFace value={((dieFace + 5) % 6) + 1} /></div>
          </div>
        </div>
        <div className="die-shadow" />
        <div className="t-hero-num t-num text-center mt-3" style={{ fontSize: 36 }}>
          {roll === null ? '—' : roll}
        </div>
        <div className="t-sub text-center mt-1">{rolling ? '擲骰中…' : roll === null ? '還沒擲骰' : '目標：小於 ' + chance + ' 達標'}</div>
      </div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      <div className="action-bar glass-strong">
        <div className="flex justify-between text-sm" style={{ fontWeight: 600 }}>
          <span>勝率 {chance}%</span>
          <span style={{ color: 'var(--color-gold-300)' }}>達標倍率 {fmtMult(payout)}</span>
        </div>
        <input
          type="range" min={10} max={90} value={chance}
          onChange={(e) => setChance(Number(e.target.value))}
          className="range"
          style={{ ['--fill' as string]: ((chance - 10) / 80) * 100 + '%' }}
          aria-label="勝率"
        />
        <div className="flex justify-between t-sub"><span>10% · 高倍率</span><span>90% · 低倍率</span></div>
        <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
        <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
        <Btn className="w-full" onClick={playGame} disabled={rolling || balance < amount}>
          {rolling ? '擲骰中…' : '擲骰 · ' + fmtMoney(amount) + ' USDT'}
        </Btn>
        <p className="t-sub" style={{ fontSize: 12 }}>達標回購 = 下注 × {fmtMult(payout)}，沒達標回購 0</p>
        <p className="t-sub" style={{ fontSize: 12 }}>RTP 約 99.00% · 莊家優勢 約 1.00%（依勝率 98.60%–99.44%）</p>
      </div>
    </div>
  );
}
