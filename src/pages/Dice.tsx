import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, Glass, NeedWallet, PageHeader } from '../components/ui';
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

  return (
    <div>
      <PageHeader title="骰子寶箱" sub={`餘額 ${balance} USDT · 擲出小於目標點數即達標`} />
      <Glass className="p-5 mb-3 text-center">
        <div className="text-7xl mb-2">{roll === null ? '🎲' : '🎲'}</div>
        <div className="text-5xl font-extrabold tabular-nums">{roll === null ? '—' : roll}</div>
        <div className="text-sm text-stone-500 mt-1">{rolling ? '擲骰中…' : roll === null ? '還沒擲骰' : '目標：小於 ' + chance}</div>
      </Glass>
      {msg ? <div className="glass rounded-2xl px-4 py-3 text-sm mb-3">{msg}</div> : null}
      <Glass className="p-4 mb-3">
        <div className="flex justify-between text-sm font-bold"><span>勝率 {chance}%</span><span className="text-amber-600">理論倍率 {payout}x</span></div>
        <input
          type="range" min={10} max={90} value={chance}
          onChange={(e) => setChance(Number(e.target.value))}
          className="w-full mt-3 accent-amber-500"
        />
        <div className="flex justify-between text-[11px] text-stone-500"><span>10% · 高倍率</span><span>90% · 低倍率</span></div>
      </Glass>
      <div className="text-xs font-bold text-stone-500 mb-2">開局金額</div>
      <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
      <Btn className="w-full mt-3" onClick={play} disabled={rolling || balance < amount}>
        {rolling ? '擲骰中…' : '擲骰 · ' + amount + ' USDT'}
      </Btn>
      <p className="text-[11px] text-stone-500 mt-2">達標依倍率分池：&lt;1.5x 稀有池 · 1.5–2.5x 平手池 · 2.5–5x 雙倍池 · 5x+ 大獎池；未達標 → 普通池。</p>
    </div>
  );
}
