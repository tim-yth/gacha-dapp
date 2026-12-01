import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import type { Rarity } from '../data';

export default function Dice() {
  const { connected, balance, openPack } = useStore();
  const [amount, setAmount] = useState(10);
  const [chance, setChance] = useState(50);
  const [rolling, setRolling] = useState(false);
  const [roll, setRoll] = useState<number | null>(null);
  const [msg, setMsg] = useState('');

  if (!connected) {
    return (
      <div>
        <PageHeader title="骰子寶箱" sub="滑桿選勝率，擲骰定寶箱" />
        <NeedWallet />
      </div>
    );
  }

  const payout = Math.round((0.95 / (chance / 100)) * 100) / 100;

  function play() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    setRolling(true);
    setRoll(null);
    let n = 0;
    const t = window.setInterval(() => {
      setRoll(Math.floor(Math.random() * 100));
      n++;
      if (n > 10) {
        window.clearInterval(t);
        const r = Math.floor(Math.random() * 100);
        setRoll(r);
        setRolling(false);
        const win = r < chance;
        let tier: Rarity;
        let result: string;
        if (!win) { tier = 'N'; result = '擲出 ' + r + '，未達標 → 普通池'; }
        else if (payout >= 5) { tier = 'UR'; result = '擲出 ' + r + '，達標 ' + payout + 'x → 大獎池'; }
        else if (payout >= 2.5) { tier = 'SSR'; result = '擲出 ' + r + '，達標 ' + payout + 'x → 雙倍池'; }
        else if (payout >= 1.5) { tier = 'SR'; result = '擲出 ' + r + '，達標 ' + payout + 'x → 平手池'; }
        else { tier = 'R'; result = '擲出 ' + r + '，達標 ' + payout + 'x → 稀有池'; }
        setMsg(result);
        window.setTimeout(() => openPack('骰子寶箱', amount, tier, result), 500);
      }
    }, 70);
  }

  const faces = [roll === null ? '—' : roll, 12, 34, 56, 78, 90];

  return (
    <div className="game">
      <PageHeader title="骰子寶箱" sub={`餘額 ${balance} USDT · 擲出小於目標點數即達標`} />
      <div className="game-stage">
        <div className="die-scene">
          <div className="die" data-rolling={rolling}>
            {faces.map((f, i) => (
              <div key={i} className="die-face t-num">{f}</div>
            ))}
          </div>
        </div>
        <div className="die-shadow" />
        <div className="t-sub text-center mt-3">{rolling ? '擲骰中…' : roll === null ? '還沒擲骰' : '目標：小於 ' + chance}</div>
      </div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      <div className="action-bar glass-strong">
        <div className="flex justify-between text-sm" style={{ fontWeight: 600 }}>
          <span>勝率 {chance}%</span>
          <span style={{ color: 'var(--color-gold-300)' }}>理論倍率 {payout}x</span>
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
        <Btn className="w-full" onClick={play} disabled={rolling || balance < amount}>
          {rolling ? '擲骰中…' : '擲骰 · ' + amount + ' USDT'}
        </Btn>
      </div>
    </div>
  );
}
