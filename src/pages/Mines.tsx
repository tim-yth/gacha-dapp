import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, Glass, NeedWallet, PageHeader } from '../components/ui';
import type { Rarity } from '../data';

interface Tile { mine: boolean; opened: boolean }

function freshBoard(mines: number): Tile[] {
  const idx = new Set<number>();
  while (idx.size < mines) idx.add(Math.floor(Math.random() * 25));
  return Array.from({ length: 25 }, (_, i) => ({ mine: idx.has(i), opened: false }));
}

export default function Mines() {
  const { connected, balance, openPack } = useStore();
  const [amount, setAmount] = useState(10);
  const [mineCount, setMineCount] = useState(3);
  const [board, setBoard] = useState<Tile[]>([]);
  const [started, setStarted] = useState(false);
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState('');

  if (!connected) {
    return (
      <div>
        <PageHeader title="尋寶挖礦" sub="5×5 棋盤，隨時收手" />
        <NeedWallet />
      </div>
    );
  }

  const opened = board.filter((t) => t.opened).length;
  const mult = opened === 0 ? 1 : Math.round(Math.pow(25 / (25 - mineCount), opened) * 100) / 100;

  function start() {
    if (balance < amount) { setMsg('試玩幣不足。'); return; }
    setBoard(freshBoard(mineCount));
    setStarted(true); setOver(false); setMsg('開始挖！每挖一格都可收手，踩雷就進普通池。');
  }

  function tierFor(cleared: number): Rarity {
    if (cleared >= 8) return 'UR';
    if (cleared >= 5) return 'SSR';
    if (cleared >= 3) return 'SR';
    if (cleared >= 1) return 'R';
    return 'N';
  }

  function clickTile(i: number) {
    if (!started || over || board[i].opened) return;
    const nb = board.map((t, j) => (j === i ? { ...t, opened: true } : t));
    setBoard(nb);
    if (nb[i].mine) {
      setOver(true);
      setMsg('踩到地雷！→ 普通池。');
      window.setTimeout(() => openPack('尋寶挖礦', amount, 'N', '踩雷 → 普通池'), 500);
    } else {
      const c = nb.filter((t) => t.opened).length;
      setMsg('安全！已挖 ' + c + ' 格，目前倍率約 ' + Math.round(Math.pow(25 / (25 - mineCount), c) * 100) / 100 + 'x，可繼續或收手。');
    }
  }

  function cashOut() {
    setOver(true);
    const tier = tierFor(opened);
    const result = '安全挖出 ' + opened + ' 格，倍率約 ' + mult + 'x → ' + tier + ' 池';
    setMsg(result);
    window.setTimeout(() => openPack('尋寶挖礦', amount, tier, result), 500);
  }

  return (
    <div>
      <PageHeader title="尋寶挖礦" sub={`餘額 ${balance} 試玩幣 · 地雷位置由種子預定`} />
      {!started || board.length === 0 ? (
        <Glass className="p-5 mb-3 text-center">
          <div className="text-5xl mb-2">⛏️</div>
          <p className="text-sm text-stone-500">選地雷數，開始挖寶。安全格越多，池位越高。</p>
        </Glass>
      ) : (
        <Glass className="p-4 mb-3">
          <div className="grid grid-cols-5 gap-2">
            {board.map((t, i) => (
              <button
                key={i}
                onClick={() => clickTile(i)}
                disabled={over}
                className={`aspect-square rounded-xl text-xl font-bold transition active:scale-95 ${
                  t.opened
                    ? t.mine ? 'bg-red-500 text-white' : 'bg-emerald-100 text-emerald-700'
                    : 'glass text-stone-400 hover:bg-white'
                }`}
              >
                {t.opened ? (t.mine ? '💣' : '💎') : '？'}
              </button>
            ))}
          </div>
          <div className="flex justify-between text-sm mt-3">
            <span>已挖 {opened} 格</span>
            <span className="font-bold text-amber-600">約 {mult}x</span>
          </div>
        </Glass>
      )}
      {msg ? <div className="glass rounded-2xl px-4 py-3 text-sm mb-3">{msg}</div> : null}
      {!started || over ? (
        <div>
          <div className="text-xs font-bold text-stone-500 mb-2">地雷數</div>
          <div className="flex gap-2 mb-3">
            {[3, 5, 10].map((n) => (
              <button key={n} onClick={() => setMineCount(n)} className={`rounded-2xl px-4 py-2 text-sm font-bold ${mineCount === n ? 'btn-primary text-white' : 'glass text-stone-700'}`}>
                {n} 顆雷
              </button>
            ))}
          </div>
          <div className="text-xs font-bold text-stone-500 mb-2">開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full mt-3" onClick={start} disabled={balance < amount}>
            {over ? '再挖一局' : '開始挖礦 · ' + amount + ' 試玩幣'}
          </Btn>
        </div>
      ) : (
        <Btn className="w-full" onClick={cashOut} disabled={opened === 0}>收手開箱（{opened} 格）</Btn>
      )}
    </div>
  );
}
