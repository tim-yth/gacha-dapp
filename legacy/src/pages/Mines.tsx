import { useState } from 'react';
import { fmtMoney, fmtMult } from '../format';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { Icon } from '../components/icons';
import { minesMult } from '../data';
import { sfx } from '../sound';

interface Tile { mine: boolean; opened: boolean }

function freshBoard(mines: number): Tile[] {
  const idx = new Set<number>();
  while (idx.size < mines) idx.add(Math.floor(Math.random() * 25));
  return Array.from({ length: 25 }, (_, i) => ({ mine: idx.has(i), opened: false }));
}

/** 星匣礦格四態：未翻（石面＋星匣刻紋）／已翻寶石（凹陷＋寶石發光）／
 *  地雷（紅裂紋＋地雷）／揭曉（局結束後全部攤開、未踩的半透明）。
 *  收手倍率 = 0.99 ÷ 存活率（精確組合數），上限 10x，期望值約 0.99x。 */
export default function Mines() {
  const { connected, balance, openPack, soundOn } = useStore();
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
  const mult = opened === 0 ? 1 : minesMult(mineCount, opened);
  const play = (n: Parameters<typeof sfx>[0]) => { if (soundOn) sfx(n); };

  function start() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('click');
    setBoard(freshBoard(mineCount));
    setStarted(true); setOver(false); setHitMine(false);
    setMsg('開始挖！每挖一格都可收手，踩雷回購 0。');
  }

  function clickTile(i: number) {
    if (!started || over || board[i].opened) return;
    const nb = board.map((t, j) => (j === i ? { ...t, opened: true } : t));
    setBoard(nb);
    if (nb[i].mine) {
      setOver(true); setHitMine(true);
      play('mine');
      setMsg('踩到地雷！回購 0 USDT。');
      window.setTimeout(() => openPack('尋寶挖礦', amount, 0, '踩雷'), 600);
    } else {
      play('gem');
      const c = nb.filter((t) => t.opened).length;
      const m = minesMult(mineCount, c);
      setMsg('安全！已挖 ' + c + ' 格，收手倍率 ' + fmtMult(m) + '，可繼續或收手。');
    }
  }

  function cashOut() {
    setOver(true);
    play('cashout');
    const back = Math.round(amount * mult * 100) / 100;
    const result = '安全挖出 ' + opened + ' 格，收手倍率 ' + fmtMult(mult) + '，回購 ' + fmtMoney(back) + ' USDT';
    setMsg(result);
    window.setTimeout(() => openPack('尋寶挖礦', amount, mult, result), 500);
  }

  function tileState(t: Tile): 'closed' | 'gem' | 'mine' | 'ghost-gem' | 'ghost-mine' {
    if (t.opened) return t.mine ? 'mine' : 'gem';
    if (over) return t.mine ? 'ghost-mine' : 'ghost-gem';
    return 'closed';
  }

  return (
    <div className="game">
      <PageHeader title="尋寶挖礦" sub="5×5 棋盤，隨時收手" />
      <div className="game-stage" style={{ justifyContent: 'flex-start', paddingTop: 4 }}>
        {started && board.length > 0 ? (
          <div className="mines-grid" data-shake={hitMine}>
            {board.map((t, i) => {
              const st = tileState(t);
              return (
                <button
                  key={i}
                  onClick={() => clickTile(i)}
                  disabled={over}
                  className="tile tile-starbox"
                  data-state={st}
                  aria-label={st === 'gem' ? '寶石' : st === 'mine' ? '地雷' : st === 'ghost-mine' ? '地雷（揭曉）' : st === 'ghost-gem' ? '寶石（揭曉）' : '未挖開 ' + (i + 1)}
                >
                  {st === 'closed' ? (
                    <span className="tile-mark"><Icon name="sparkle" size={14} /></span>
                  ) : st === 'gem' ? (
                    <span className="tile-gem"><Icon name="gem" size={22} /></span>
                  ) : st === 'mine' ? (
                    <span className="tile-mine"><Icon name="mine" size={22} /></span>
                  ) : st === 'ghost-gem' ? (
                    <span className="tile-ghost"><Icon name="gem" size={18} /></span>
                  ) : (
                    <span className="tile-ghost"><Icon name="mine" size={18} /></span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="surface p-6 text-center" style={{ margin: '32px 0' }}>
            <span className="icon-tile" style={{ margin: '0 auto 12px' }}><Icon name="pickaxe" size={22} /></span>
            <p className="t-sub">選地雷數，開始挖寶。安全格越多，收手倍率越高。</p>
          </div>
        )}
        {started ? (
          <div className="flex justify-between mt-4">
            <span className="t-sub">已挖 {opened} 格</span>
            <span className="t-body t-num" style={{ fontWeight: 700, color: 'var(--color-gold-300)' }}>收手約 {fmtMult(mult)}</span>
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
              <button key={n} onClick={() => { play('click'); setMineCount(n); }} aria-pressed={mineCount === n} className="chip flex-1 t-num">{n} 顆雷</button>
            ))}
          </div>
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full" onClick={start} disabled={balance < amount}>
            {over ? '再挖一局' : '開始挖礦 · ' + fmtMoney(amount) + ' USDT'}
          </Btn>
          <p className="t-sub" style={{ fontSize: 12 }}>RTP 約 99.00% · 莊家優勢 約 1.00%（收手倍率上限 10.00x，深挖觸頂後莊家更有利）</p>
        </div>
      ) : (
        <div className="action-bar glass-strong">
          <Btn className="w-full" onClick={cashOut} disabled={opened === 0}>收手開箱（{opened} 格 · 約 {fmtMult(mult)}）</Btn>
        </div>
      )}
    </div>
  );
}
