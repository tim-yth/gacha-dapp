import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { Icon } from '../components/icons';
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
  const [hitMine, setHitMine] = useState(false);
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
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    setBoard(freshBoard(mineCount));
    setStarted(true); setOver(false); setHitMine(false);
    setMsg('開始挖！每挖一格都可收手，踩雷就進普通池。');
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
      setOver(true); setHitMine(true);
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
    <div className="game">
      <PageHeader title="尋寶挖礦" sub={`餘額 ${balance} USDT`} />
      <div className="game-stage" style={{ justifyContent: 'flex-start', paddingTop: 4 }}>
        {started && board.length > 0 ? (
          <div className="mines-grid" data-shake={hitMine}>
            {board.map((t, i) => (
              <button
                key={i}
                onClick={() => clickTile(i)}
                disabled={over}
                className="tile"
                data-open={t.opened}
                data-mine={t.mine && t.opened}
                aria-label={t.opened ? (t.mine ? '地雷' : '寶石') : '未挖開 ' + (i + 1)}
              >
                {t.opened ? (
                  t.mine ? <Icon name="mine" size={22} /> : <span className="tile-gem"><Icon name="gem" size={22} /></span>
                ) : (
                  <span className="tile-dot" />
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="surface p-6 text-center" style={{ margin: '32px 0' }}>
            <span className="icon-tile" style={{ margin: '0 auto 12px' }}><Icon name="pickaxe" size={22} /></span>
            <p className="t-sub">選地雷數，開始挖寶。安全格越多，池位越高。</p>
          </div>
        )}
        {started ? (
          <div className="flex justify-between mt-4">
            <span className="t-sub">已挖 {opened} 格</span>
            <span className="t-body t-num" style={{ fontWeight: 700, color: 'var(--color-gold-300)' }}>約 {mult}x</span>
          </div>
        ) : null}
      </div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      {!started || over ? (
        <div className="action-bar glass-strong">
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>地雷數</div>
          <div className="flex gap-2">
            {[3, 5, 10].map((n) => (
              <button key={n} onClick={() => setMineCount(n)} aria-pressed={mineCount === n} className="chip flex-1 t-num">{n} 顆雷</button>
            ))}
          </div>
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full" onClick={start} disabled={balance < amount}>
            {over ? '再挖一局' : '開始挖礦 · ' + amount + ' USDT'}
          </Btn>
        </div>
      ) : (
        <div className="action-bar glass-strong">
          <Btn className="w-full" onClick={cashOut} disabled={opened === 0}>收手開箱（{opened} 格）</Btn>
        </div>
      )}
    </div>
  );
}
