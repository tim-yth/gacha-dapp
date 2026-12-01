// 20 款新遊戲（自 EngineAPI 移植，React 重寫）
// 來源：Tim 自己的 private repo tim-yth/engineapi-archive
// web/public/casino-games/（25 款；其中 blackjack/crash/dice/mines/plinko
// 已有 React 原生版，以現有版為準，不重複造輪子）。
// 移植方式說明：原版前端只是皮，結果由後端 RPC（payout_quota / multiplier）
// 回傳，稀疏 clone 裡沒有 controller，無法原樣 iframe 搬運；所以玩法、
// 規則、賠付結構、動畫照原版重寫成本地 RNG 版，賠付一律對標原版 1% 莊家
// 優勢模型（flip 1.98x、limbo/pump/slide 1%、tower 4/3 複利、chicken
// 0.99/safeProb 等皆為原版公式）。買回價 = 下注 × 遊戲倍率，卡只是容器。
// 標準牌桌（百家樂、輪盤、視訊撲克、紅狗）用正規賭場標準賠付表，不亂改。
import { useState } from 'react';
import { fmtMoney, fmtMult } from '../format';
import { useStore } from '../store';
import type { Page } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import type { IconName } from '../components/icons';
import { sfx } from '../sound';
import type { SfxName } from '../sound';

// ---------- 共用 ----------
export interface NewGameSpec { id: Page; name: string; desc: string; icon: IconName; tag: string; rtp: string; }
export const NEW_GAMES: NewGameSpec[] = [
  { id: 'flip', name: '拋硬幣開卡', desc: '50/50，正面反面，命中 1.98x', icon: 'sparkle', tag: '快速', rtp: 'RTP 99.00% · 莊家優勢 1.00%' },
  { id: 'limbo', name: '林波開箱', desc: '選目標倍率，數字超過目標即贏', icon: 'rocket', tag: '高倍', rtp: 'RTP 99.00% · 莊家優勢 1.00%' },
  { id: 'slide', name: '滑軌開箱', desc: '滑軌停在目標之上即贏', icon: 'arrowRight', tag: '高倍', rtp: 'RTP 99.00% · 莊家優勢 1.00%' },
  { id: 'pump', name: '氣球開箱', desc: '氣球撐到目標倍率即贏', icon: 'flame', tag: '刺激', rtp: 'RTP 99.00% · 莊家優勢 1.00%' },
  { id: 'hilo', name: '猜大小', desc: '猜下一張比現在大或小，可連續過關', icon: 'spade', tag: '連關', rtp: 'RTP 每步 99.00% · 連關期望值 0.99^k' },
  { id: 'chicken', name: '小雞過馬路', desc: '8 條車道，過一條倍率漲一次', icon: 'arrowRight', tag: '連關', rtp: 'RTP 每步 99.00% · 連關期望值 0.99^k' },
  { id: 'tower', name: '高塔攀爬', desc: '9 關，每關 4 格 1 雷，倍率複利', icon: 'shield', tag: '策略', rtp: 'RTP 99.00% · 莊家優勢 1.00%' },
  { id: 'rps', name: '猜拳連勝', desc: '贏一局倍率 ×2.97，平手重出', icon: 'hand', tag: '連勝', rtp: 'RTP 每局 99.00% · 連勝期望值 0.99^k' },
  { id: 'bars', name: '酒吧轉盤', desc: '押一段，轉盤停在該段即中', icon: 'burst', tag: '轉盤', rtp: 'RTP 99.00% · 莊家優勢 1.00%' },
  { id: 'wheel', name: '幸運轉盤', desc: '54 格轉盤，最高 50x', icon: 'history', tag: '轉盤', rtp: 'RTP 約 98.75% · 莊家優勢 約 1.25%' },
  { id: 'andarbahar', name: '安達巴哈', desc: '選安達或巴哈，先出同點者贏', icon: 'spade', tag: '紙牌', rtp: 'RTP 約 99.40%（安達）· 約 98.94%（巴哈）' },
  { id: 'dragontiger', name: '龍虎鬥', desc: '龍虎各一張牌，比大，押和 16.83x', icon: 'heart', tag: '紙牌', rtp: 'RTP 約 99.06% · 莊家優勢 約 0.94%' },
  { id: 'baccarat', name: '百家樂', desc: '閒 2.00x · 莊 1.95x · 和 9.00x', icon: 'blackjack', tag: '經典', rtp: 'RTP 閒 98.76% · 莊 98.94%（8 副牌標準）' },
  { id: 'reddog', name: '紅狗', desc: '第三張落在兩牌之間即贏', icon: 'diamond', tag: '紙牌', rtp: 'RTP 約 99.00% · 莊家優勢 約 1.00%' },
  { id: 'sicbo', name: '骰寶', desc: '大/小 1.98x，押總和與圍骰', icon: 'dice', tag: '骰子', rtp: 'RTP 約 99.00% · 莊家優勢 約 1.00%' },
  { id: 'keno', name: '基諾', desc: '1–40 選 10 個號，開 10 個號', icon: 'sparkle', tag: '樂透', rtp: 'RTP 約 99.04% · 莊家優勢 約 0.96%' },
  { id: 'diamonds', name: '鑽石連線', desc: '發 7 顆寶石，同種越多倍率越高', icon: 'diamond', tag: '寶石', rtp: 'RTP 約 98.93% · 莊家優勢 約 1.07%' },
  { id: 'roulette', name: '輪盤', desc: '歐式單零，紅黑 2.00x · 單號 36.00x', icon: 'globe', tag: '經典', rtp: 'RTP 97.30% · 莊家優勢 2.70%（歐式單零標準）' },
  { id: 'videopoker', name: '視訊撲克', desc: 'Jacks or Better，9/6 滿付表', icon: 'club', tag: '撲克', rtp: 'RTP 99.54%（最佳策略 · 9/6 標準）' },
  { id: 'slot', name: '老虎機', desc: '5 軸 3 行，10 條中獎線', icon: 'gem', tag: '拉霸', rtp: 'RTP 約 99.00% · 莊家優勢 約 1.00%' },
];
export const NEW_GAME_IDS = NEW_GAMES.map((g) => g.id);

const r2 = (x: number) => Math.round(x * 100) / 100;

function useSettle(game: string) {
  const { openPack } = useStore();
  return (amount: number, mult: number, result: string, win: boolean, soundOn: boolean) => {
    if (soundOn) sfx(win ? 'win' : mult === 1 ? 'push' : 'lose');
    window.setTimeout(() => openPack(game, amount, mult, result), 450);
  };
}
function usePlay() {
  const { soundOn } = useStore();
  return (n: SfxName) => { if (soundOn) sfx(n); };
}

// ---------- 撲克牌共用 ----------
const SUITS = [
  { s: '♠', red: false },
  { s: '♥', red: true },
  { s: '♦', red: true },
  { s: '♣', red: false },
];
interface PCard { rank: number; suit: number }
function rankLabel(r: number): string { return r === 1 ? 'A' : r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : String(r); }
function shuffledDeck(): PCard[] {
  const d: PCard[] = [];
  for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) d.push({ rank: r, suit: s });
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
function CardView({ c, small }: { c: PCard; small?: boolean }) {
  const su = SUITS[c.suit];
  return (
    <div
      style={{
        width: small ? 44 : 56, height: small ? 62 : 80, borderRadius: 8, background: '#F3EFE4',
        color: su.red ? '#B4453B' : '#1B1F2E', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', fontWeight: 700,
        fontSize: small ? 15 : 19, lineHeight: 1.1, flexShrink: 0,
        boxShadow: 'inset 0 0 0 0.5px rgba(0,0,0,0.15), 0 6px 14px -6px rgba(0,0,0,0.7)',
      }}
    >
      <span>{rankLabel(c.rank)}</span>
      <span style={{ fontSize: small ? 16 : 20 }}>{su.s}</span>
    </div>
  );
}
function CardBack({ small }: { small?: boolean }) {
  return (
    <div
      style={{
        width: small ? 44 : 56, height: small ? 62 : 80, borderRadius: 8, flexShrink: 0,
        background: 'linear-gradient(160deg,#1C2244,#0F1229)',
        boxShadow: 'inset 0 0 0 1px rgba(232,200,120,0.55), inset 0 0 0 4px #12162F, 0 6px 14px -6px rgba(0,0,0,0.7)',
        display: 'grid', placeItems: 'center', color: 'var(--color-gold-300)', fontWeight: 700, fontSize: 18,
      }}
    >✦</div>
  );
}

// ---------- 殼 ----------
function GameShell({ title, sub, rtp, msg, amount, setAmount, balance, action, children, busy }: {
  title: string; sub: string; rtp: string; msg: string;
  amount: number; setAmount: (n: number) => void; balance: number;
  action: React.ReactNode; children: React.ReactNode; busy?: boolean;
}) {
  return (
    <div className="game">
      <PageHeader title={title} sub={sub} />
      <div className="game-stage">{children}</div>
      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>
      <div className="action-bar glass-strong">
        <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
        <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
        {action}
        <p className="t-sub" style={{ fontSize: 12 }}>{rtp}</p>
        <p className="t-sub" style={{ fontSize: 12 }}>回購價 = 下注 × 遊戲倍率 · 開局即開一張收藏卡，72 小時內可賣回</p>
      </div>
      {busy ? null : null}
    </div>
  );
}
function useAmount() { return useState(10); }

// ---------- 1. 拋硬幣 ----------
// 原版：50/50，命中 1.98x，莊家優勢 1%。
export function FlipGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance, openPack } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [side, setSide] = useState<'heads' | 'tails'>('heads');
  const [flipping, setFlipping] = useState(false);
  const [res, setRes] = useState<'heads' | 'tails' | null>(null);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('flip'); setFlipping(true); setRes(null); setMsg('拋硬幣中…');
    window.setTimeout(() => {
      const win = Math.random() < 0.5;
      const r = win ? side : side === 'heads' ? 'tails' : 'heads';
      setRes(r); setFlipping(false);
      const m = win ? 1.98 : 0;
      setMsg(win ? `開出${r === 'heads' ? '正面' : '反面'}，命中！回購倍率 1.98x，回購 ${fmtMoney(amount * 1.98)} USDT。` : `開出${r === 'heads' ? '正面' : '反面'}，沒命中，回購 0 USDT。`);
      settle(amount, m, win ? '拋硬幣命中 1.98x' : '拋硬幣沒命中', win, true);
      void openPack;
    }, 700);
  }
  return (
    <GameShell title={spec.name} sub="選正面或反面，命中 1.98x" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex gap-2">
          <button onClick={() => setSide('heads')} aria-pressed={side === 'heads'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>正面</button>
          <button onClick={() => setSide('tails')} aria-pressed={side === 'tails'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>反面</button>
        </div>
        <Btn className="w-full" onClick={playGame} disabled={flipping || balance < amount}>{flipping ? '拋硬幣中…' : `拋硬幣 · ${fmtMoney(amount)} USDT`}</Btn>
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0' }}>
        <div style={{
          width: 132, height: 132, borderRadius: '50%', display: 'grid', placeItems: 'center',
          background: 'linear-gradient(160deg,#E8C878,#B98C26)', color: '#17120A', fontSize: 30, fontWeight: 800,
          boxShadow: 'inset 0 0 0 3px rgba(255,244,214,0.6), 0 16px 32px -12px rgba(0,0,0,0.8)',
          transform: flipping ? 'rotateY(720deg) scale(0.9)' : 'none',
          transition: 'transform 700ms cubic-bezier(0.22,1,0.36,1)',
        }}>
          {res === null ? '?' : res === 'heads' ? '正' : '反'}
        </div>
      </div>
      <div className="t-sub text-center">你選：{side === 'heads' ? '正面' : '反面'} · 命中 1.98x，沒中 0x</div>
    </GameShell>
  );
}

// ---------- 2. 林波 ----------
// 原版：目標倍率 t，勝率 = 0.99 / t，贏得 t。結果數 P(結果 > x) = 0.99 / x。
export function LimboGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [target, setTarget] = useState(2);
  const [rolling, setRolling] = useState(false);
  const [val, setVal] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const chance = (0.99 / target) * 100;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('dice'); setRolling(true); setVal(null);
    let n = 0;
    const t = window.setInterval(() => {
      setVal(r2(1 + Math.random() * target * 1.5));
      n++;
      if (n > 12) {
        window.clearInterval(t);
        const u = Math.random();
        const result = r2(Math.min(100, 0.99 / Math.max(u, 0.0001)));
        setVal(result); setRolling(false);
        const win = result >= target;
        const m = win ? target : 0;
        setMsg(win ? `結果 ${fmtMult(result)} ≥ 目標 ${fmtMult(target)}，贏！回購 ${fmtMoney(amount * target)} USDT。` : `結果 ${fmtMult(result)} ＜ 目標 ${fmtMult(target)}，回購 0 USDT。`);
        settle(amount, m, win ? `林波 ${fmtMult(result)} ≥ ${fmtMult(target)}` : `林波 ${fmtMult(result)} ＜ ${fmtMult(target)}`, win, true);
      }
    }, 60);
  }
  return (
    <GameShell title={spec.name} sub="結果倍率超過目標即贏" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex justify-between text-sm" style={{ fontWeight: 600 }}><span>目標 {fmtMult(target)}</span><span style={{ color: 'var(--color-gold-300)' }}>勝率 {chance.toFixed(2)}%</span></div>
        <input type="range" min={1.01} max={20} step={0.01} value={target} onChange={(e) => setTarget(Number(e.target.value))} className="range" style={{ ['--fill' as string]: ((target - 1.01) / 18.99) * 100 + '%' }} aria-label="目標倍率" />
        <div className="flex justify-between t-sub"><span>1.01x · 高勝率</span><span>20.00x · 低勝率</span></div>
        <Btn className="w-full" onClick={playGame} disabled={rolling || balance < amount}>{rolling ? '開獎中…' : `下注 · ${fmtMoney(amount)} USDT`}</Btn>
      </>}>
      <div className="t-hero-num t-num text-center" style={{ fontSize: 56 }}>{val === null ? '—' : fmtMult(val)}</div>
      <div className="t-sub text-center mt-1">{rolling ? '開獎中…' : val === null ? '還沒開獎' : `目標 ${fmtMult(target)} · 勝率 ${chance.toFixed(2)}%`}</div>
    </GameShell>
  );
}

// ---------- 3. 滑軌 ----------
// 原版與林波同數學：目標倍率 t，勝率 0.99 / t；視覺是滑軌上的結果標記。
export function SlideGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [target, setTarget] = useState(2);
  const [sliding, setSliding] = useState(false);
  const [val, setVal] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const chance = (0.99 / target) * 100;
  const pct = (v: number) => Math.min(100, (Math.log(Math.max(v, 1)) / Math.log(10)) * 100);
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('dice'); setSliding(true); setVal(null);
    let n = 0;
    const t = window.setInterval(() => {
      setVal(r2(1 + Math.random() * target * 1.5));
      n++;
      if (n > 12) {
        window.clearInterval(t);
        const result = r2(Math.min(10, 0.99 / Math.max(Math.random(), 0.0001)));
        setVal(result); setSliding(false);
        const win = result >= target;
        setMsg(win ? `滑到 ${fmtMult(result)} ≥ 目標 ${fmtMult(target)}，贏！回購 ${fmtMoney(amount * target)} USDT。` : `滑到 ${fmtMult(result)} ＜ 目標 ${fmtMult(target)}，回購 0 USDT。`);
        settle(amount, win ? target : 0, win ? `滑軌 ${fmtMult(result)} ≥ ${fmtMult(target)}` : `滑軌 ${fmtMult(result)} ＜ ${fmtMult(target)}`, win, true);
      }
    }, 60);
  }
  return (
    <GameShell title={spec.name} sub="滑軌停在目標之上即贏" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex justify-between text-sm" style={{ fontWeight: 600 }}><span>目標 {fmtMult(target)}</span><span style={{ color: 'var(--color-gold-300)' }}>勝率 {chance.toFixed(2)}%</span></div>
        <input type="range" min={1.1} max={10} step={0.01} value={target} onChange={(e) => setTarget(Number(e.target.value))} className="range" style={{ ['--fill' as string]: ((target - 1.1) / 8.9) * 100 + '%' }} aria-label="目標倍率" />
        <Btn className="w-full" onClick={playGame} disabled={sliding || balance < amount}>{sliding ? '滑動中…' : `滑動 · ${fmtMoney(amount)} USDT`}</Btn>
      </>}>
      <div style={{ position: 'relative', height: 64, margin: '24px 8px 8px', borderRadius: 12, background: 'rgba(255,255,255,0.05)', boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.1)' }}>
        <div style={{ position: 'absolute', left: pct(target) + '%', top: -8, bottom: -8, width: 2, background: 'var(--color-gold-300)', transform: 'translateX(-1px)' }} />
        <div style={{ position: 'absolute', left: pct(target) + '%', top: -26, transform: 'translateX(-50%)', fontSize: 12, color: 'var(--color-gold-300)', fontWeight: 700, whiteSpace: 'nowrap' }}>目標 {fmtMult(target)}</div>
        {val !== null ? (
          <div style={{ position: 'absolute', left: pct(val) + '%', top: '50%', transform: 'translate(-50%,-50%)', width: 34, height: 34, borderRadius: '50%', background: 'var(--color-gold-500)', display: 'grid', placeItems: 'center', fontWeight: 800, color: '#17120A', fontSize: 12, boxShadow: '0 6px 16px -4px rgba(0,0,0,0.7)', transition: 'left 120ms ease' }}>
            {val.toFixed(1)}
          </div>
        ) : null}
      </div>
      <div className="t-sub text-center">{sliding ? '滑動中…' : val === null ? '還沒滑動' : `結果 ${fmtMult(val)}`}</div>
    </GameShell>
  );
}

// ---------- 4. 氣球 ----------
// 原版：目標倍率 t，爆破點 P(爆破 > x) = 0.99 / x；撐到目標即贏 t，提前爆回購 0。
export function PumpGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [target, setTarget] = useState(2);
  const [pumping, setPumping] = useState(false);
  const [size, setSize] = useState(1);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const chance = (0.99 / target) * 100;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('rocket'); setPumping(true); setSize(1);
    const burstAt = r2(Math.min(20, 0.99 / Math.max(Math.random(), 0.0001)));
    let cur = 1;
    const t = window.setInterval(() => {
      cur = r2(cur + 0.12);
      setSize(Math.min(cur, burstAt));
      if (cur >= target || cur >= burstAt) {
        window.clearInterval(t);
        setPumping(false);
        const win = burstAt >= target;
        if (win) { play('cashout'); setMsg(`氣球撐到 ${fmtMult(target)} 沒爆！回購 ${fmtMoney(amount * target)} USDT。`); }
        else { play('crash'); setMsg(`氣球在 ${fmtMult(burstAt)} 爆了，沒撐到 ${fmtMult(target)}，回購 0 USDT。`); }
        settle(amount, win ? target : 0, win ? `氣球撐到 ${fmtMult(target)}` : `氣球 ${fmtMult(burstAt)} 爆了`, win, true);
      }
    }, 90);
  }
  return (
    <GameShell title={spec.name} sub="氣球撐到目標倍率即贏，爆了就歸零" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex justify-between text-sm" style={{ fontWeight: 600 }}><span>目標 {fmtMult(target)}</span><span style={{ color: 'var(--color-gold-300)' }}>勝率 {chance.toFixed(2)}%</span></div>
        <input type="range" min={1.1} max={10} step={0.01} value={target} onChange={(e) => setTarget(Number(e.target.value))} className="range" style={{ ['--fill' as string]: ((target - 1.1) / 8.9) * 100 + '%' }} aria-label="目標倍率" />
        <Btn className="w-full" onClick={playGame} disabled={pumping || balance < amount}>{pumping ? '充氣中…' : `充氣 · ${fmtMoney(amount)} USDT`}</Btn>
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', padding: '16px 0 4px' }}>
        <div style={{
          width: 110 * Math.min(size, 3) / 1.6 + 40, height: 130 * Math.min(size, 3) / 1.6 + 50, borderRadius: '50% 50% 48% 48%',
          background: 'radial-gradient(circle at 35% 30%, #F6E9C6, #E8C878 45%, #B98C26)',
          display: 'grid', placeItems: 'center', fontWeight: 800, color: '#17120A', fontSize: 22,
          transition: 'width 120ms ease, height 120ms ease', boxShadow: '0 18px 30px -12px rgba(0,0,0,0.7)',
        }}>
          {size.toFixed(2)}x
        </div>
      </div>
      <div className="t-sub text-center">{pumping ? '充氣中…' : '目標 ' + fmtMult(target) + ' · 勝率 ' + chance.toFixed(2) + '%'}</div>
    </GameShell>
  );
}

// ---------- 5. 猜大小 ----------
// 原版：看當前牌，猜下一張更大或更小，倍率 = 0.99 / 勝率；同點退回（不輸不贏，
// 換一張繼續）；可隨時收手。單張牌點 1–13。
export function HiloGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [cur, setCur] = useState<number | null>(null);
  const [mult, setMult] = useState(1);
  const [level, setLevel] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const pHi = cur === null ? 0 : (13 - cur) / 13;
  const pLo = cur === null ? 0 : (cur - 1) / 13;
  const mHi = pHi > 0 ? r2(0.99 / pHi) : 0;
  const mLo = pLo > 0 ? r2(0.99 / pLo) : 0;
  function start() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal');
    setCur(1 + Math.floor(Math.random() * 13)); setMult(1); setLevel(0); setMsg('猜下一張比現在大或小。');
  }
  function guess(dir: 'hi' | 'lo') {
    if (cur === null || busy) return;
    const p = dir === 'hi' ? pHi : pLo;
    const m = dir === 'hi' ? mHi : mLo;
    if (p <= 0) { setMsg('這邊不可能中，換一邊。'); return; }
    setBusy(true); play('flip');
    window.setTimeout(() => {
      const next = 1 + Math.floor(Math.random() * 13);
      if (next === cur) {
        play('push'); setCur(next); setBusy(false); setMsg(`下一張也是 ${next} 點，同點退回，換一張繼續。`);
        return;
      }
      const win = dir === 'hi' ? next > cur : next < cur;
      setCur(next); setBusy(false);
      if (!win) {
        setMsg(`下一張 ${next} 點，猜錯了，回購 0 USDT。`);
        settle(amount, 0, `猜大小第 ${level + 1} 關猜錯`, false, true);
        setCur(null); setMult(1); setLevel(0);
      } else {
        const nm = r2(mult * m);
        setMult(nm); setLevel(level + 1);
        setMsg(`下一張 ${next} 點，猜對！目前倍率 ${fmtMult(nm)}，可繼續或收手。`);
      }
    }, 400);
  }
  function cashOut() {
    if (cur === null || level === 0) return;
    play('cashout');
    setMsg(`收手！${level} 關全對，倍率 ${fmtMult(mult)}，回購 ${fmtMoney(amount * mult)} USDT。`);
    settle(amount, mult, `猜大小連過 ${level} 關收手 ${fmtMult(mult)}`, true, true);
    setCur(null); setMult(1); setLevel(0);
  }
  return (
    <GameShell title={spec.name} sub="猜下一張更大或小，可連續過關收手" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        {cur === null
          ? <Btn className="w-full" onClick={start} disabled={balance < amount}>開始 · {fmtMoney(amount)} USDT</Btn>
          : <>
            <div className="flex gap-2">
              <Btn className="flex-1" onClick={() => guess('hi')} disabled={busy || pHi <= 0}>更大 · {mHi > 0 ? fmtMult(mHi) : '—'}</Btn>
              <Btn className="flex-1" onClick={() => guess('lo')} disabled={busy || pLo <= 0}>更小 · {mLo > 0 ? fmtMult(mLo) : '—'}</Btn>
            </div>
            <Btn variant="ghost" className="w-full" onClick={cashOut} disabled={level === 0}>收手 · 目前 {fmtMult(mult)}（回購 {fmtMoney(amount * mult)} USDT）</Btn>
          </>}
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '8px 0' }}>
        <div style={{ width: 84, height: 116, borderRadius: 12, background: '#F3EFE4', color: '#1B1F2E', display: 'grid', placeItems: 'center', fontSize: 44, fontWeight: 800, boxShadow: '0 10px 22px -8px rgba(0,0,0,0.7)' }}>
          {cur === null ? '?' : cur}
        </div>
        <div className="t-body t-num" style={{ fontWeight: 700 }}>目前倍率 {fmtMult(mult)} · 已過 {level} 關</div>
        <div className="t-sub">更大勝率 {(pHi * 100).toFixed(1)}% · 更小勝率 {(pLo * 100).toFixed(1)}% · 同點退回</div>
      </div>
    </GameShell>
  );
}

// ---------- 6. 小雞過馬路 ----------
// 原版：8 條車道，每條安全機率依難度（easy 0.96 / medium 0.85 / hard 0.70 /
// daredevil 0.50），過一條倍率 ×（0.99 / 安全機率），被撞回購 0，隨時收手。
const CHICKEN_DIFF = [
  { id: 'easy', name: '簡單', safe: 0.96 },
  { id: 'medium', name: '中等', safe: 0.85 },
  { id: 'hard', name: '困難', safe: 0.7 },
  { id: 'daredevil', name: '極限', safe: 0.5 },
] as const;
export function ChickenGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [diff, setDiff] = useState<(typeof CHICKEN_DIFF)[number]>(CHICKEN_DIFF[1]);
  const [pos, setPos] = useState(0);
  const [mult, setMult] = useState(1);
  const [msg, setMsg] = useState('');
  const [over, setOver] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const stepMult = r2(0.99 / diff.safe);
  function start() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal'); setPos(0); setMult(1); setOver(false); setMsg('按「過一條車道」開始，小心來車。');
  }
  function cross() {
    if (pos >= 8 || over) return;
    play('click');
    const safe = Math.random() < diff.safe;
    if (!safe) {
      play('crash'); setOver(true);
      setMsg(`第 ${pos + 1} 條車道被撞了，回購 0 USDT。`);
      settle(amount, 0, `小雞第 ${pos + 1} 條車道被撞`, false, true);
      return;
    }
    const nm = r2(mult * stepMult);
    setMult(nm); setPos(pos + 1); play('gem');
    if (pos + 1 >= 8) {
      setMsg(`8 條全過！倍率 ${fmtMult(nm)}，回購 ${fmtMoney(amount * nm)} USDT。`);
      settle(amount, nm, `小雞 8 條全過 ${fmtMult(nm)}`, true, true);
      setOver(true);
    } else {
      setMsg(`過了第 ${pos + 1} 條車道，目前倍率 ${fmtMult(nm)}，可繼續或收手。`);
    }
  }
  function cashOut() {
    if (pos === 0 || over) return;
    play('cashout');
    setMsg(`收手！過了 ${pos} 條車道，倍率 ${fmtMult(mult)}，回購 ${fmtMoney(amount * mult)} USDT。`);
    settle(amount, mult, `小雞過 ${pos} 條收手 ${fmtMult(mult)}`, true, true);
    setOver(true);
  }
  return (
    <GameShell title={spec.name} sub="過一條車道倍率漲一次，被撞歸零" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex gap-2">
          {CHICKEN_DIFF.map((d) => (
            <button key={d.id} onClick={() => setDiff(d)} aria-pressed={diff.id === d.id} className="chip flex-1" style={{ minHeight: 44, fontWeight: 600, fontSize: 13 }}>{d.name}</button>
          ))}
        </div>
        <div className="t-sub">難度 {diff.name} · 每條安全 {(diff.safe * 100).toFixed(0)}% · 每過一條 ×{fmtMult(stepMult)}</div>
        {pos === 0 && !over
          ? <Btn className="w-full" onClick={start} disabled={balance < amount}>開始 · {fmtMoney(amount)} USDT</Btn>
          : <>
            <Btn className="w-full" onClick={cross} disabled={over || pos >= 8}>過一條車道</Btn>
            <Btn variant="ghost" className="w-full" onClick={cashOut} disabled={over || pos === 0}>收手 · 目前 {fmtMult(mult)}（回購 {fmtMoney(amount * mult)} USDT）</Btn>
          </>}
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {Array.from({ length: 8 }, (_, i) => {
          const lane = 8 - i;
          const passed = pos >= lane;
          const current = pos + 1 === lane && !over;
          return (
            <div key={lane} style={{ height: 34, borderRadius: 8, background: passed ? 'rgba(124,196,164,0.16)' : 'rgba(255,255,255,0.05)', boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', padding: '0 10px', gap: 8 }}>
              <span className="t-sub" style={{ width: 28 }}>L{lane}</span>
              {current ? (
                <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#F6E9C6', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, color: '#17120A' }}>雞</span>
              ) : passed ? <span style={{ color: '#7CC4A4', fontWeight: 700 }}>✓ 安全</span> : <span className="t-sub">—</span>}
              <span className="t-sub t-num" style={{ marginLeft: 'auto' }}>{fmtMult(r2(Math.pow(stepMult, lane)))}x</span>
            </div>
          );
        })}
      </div>
      <div className="t-sub text-center mt-2">已過 {pos} / 8 條 · 目前倍率 {fmtMult(mult)}</div>
    </GameShell>
  );
}

// ---------- 7. 高塔 ----------
// 原版：9 關，每關 4 格 1 雷，倍率每關複利 4/3，首關 ×0.99（莊家優勢 1%）。
// mult(level) = 0.99 × (4/3)^level，收手期望值恆為 0.99x。
export function TowerGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [level, setLevel] = useState(0);
  const [mines, setMines] = useState<number[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const [over, setOver] = useState(false);
  const [started, setStarted] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const multAt = (l: number) => (l === 0 ? 0 : r2(0.99 * Math.pow(4 / 3, l)));
  function start() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal');
    const m = Array.from({ length: 9 }, () => Math.floor(Math.random() * 4));
    setMines(m); setPicked([]); setLevel(0); setOver(false); setStarted(true);
    setMsg('從第 1 關開始，每關選 1 格，踩到雷歸零。');
  }
  function pick(col: number) {
    if (!started || over || level >= 9) return;
    if (col === mines[level]) {
      play('mine'); setOver(true);
      setMsg(`第 ${level + 1} 關踩到雷了，回購 0 USDT。`);
      settle(amount, 0, `高塔第 ${level + 1} 關踩雷`, false, true);
      return;
    }
    play('gem');
    const np = [...picked, col];
    setPicked(np);
    const nl = level + 1;
    setLevel(nl);
    if (nl >= 9) {
      setMsg(`9 關全過！倍率 ${fmtMult(multAt(9))}，回購 ${fmtMoney(amount * multAt(9))} USDT。`);
      settle(amount, multAt(9), `高塔 9 關全過 ${fmtMult(multAt(9))}`, true, true);
      setOver(true);
    } else {
      setMsg(`第 ${nl} 關安全！目前倍率 ${fmtMult(multAt(nl))}，可繼續或收手。`);
    }
  }
  function cashOut() {
    if (level === 0 || over) return;
    play('cashout');
    setMsg(`收手！過了 ${level} 關，倍率 ${fmtMult(multAt(level))}，回購 ${fmtMoney(amount * multAt(level))} USDT。`);
    settle(amount, multAt(level), `高塔過 ${level} 關收手 ${fmtMult(multAt(level))}`, true, true);
    setOver(true);
  }
  return (
    <GameShell title={spec.name} sub="每關 4 格 1 雷，倍率每關複利 4/3" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        {!started || over
          ? <Btn className="w-full" onClick={start} disabled={balance < amount}>{over ? '再爬一次' : '開始攀爬'} · {fmtMoney(amount)} USDT</Btn>
          : <Btn variant="ghost" className="w-full" onClick={cashOut} disabled={level === 0}>收手 · 目前 {fmtMult(multAt(level))}（回購 {fmtMoney(amount * multAt(level))} USDT）</Btn>}
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column-reverse', gap: 6 }}>
        {Array.from({ length: 9 }, (_, r) => {
          const isCurrent = started && !over && level === r;
          const isDone = level > r;
          const mineCol = over ? mines[r] : -1;
          return (
            <div key={r} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="t-sub" style={{ width: 26 }}>L{r + 1}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, flex: 1 }}>
                {Array.from({ length: 4 }, (_, c) => {
                  const hit = isDone && picked[r] === c;
                  const boom = mineCol === c;
                  return (
                    <button
                      key={c} onClick={() => { if (isCurrent) pick(c); }}
                      disabled={!isCurrent}
                      style={{
                        aspectRatio: '1.6', borderRadius: 10, border: 0, cursor: isCurrent ? 'pointer' : 'default',
                        background: boom ? 'rgba(224,128,111,0.25)' : hit ? 'rgba(124,196,164,0.2)' : isCurrent ? 'rgba(232,200,120,0.16)' : 'rgba(255,255,255,0.05)',
                        boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.12)',
                        color: boom ? '#E0806F' : hit ? '#7CC4A4' : 'var(--color-mist)', fontSize: 16, fontWeight: 700,
                      }}
                    >{boom ? '✕' : hit ? '✓' : ''}</button>
                  );
                })}
              </div>
              <span className="t-sub t-num" style={{ width: 52, textAlign: 'right' }}>{fmtMult(multAt(r + 1))}</span>
            </div>
          );
        })}
      </div>
      <div className="t-sub text-center mt-2">已過 {level} / 9 關 · 目前倍率 {fmtMult(multAt(level))}</div>
    </GameShell>
  );
}

// ---------- 8. 猜拳 ----------
// 原版：連勝階梯，贏一局倍率 ×2.97（勝率 1/3 × 2.97 = 0.99），平手重出不計，
// 輸了歸零，隨時收手。
export function RpsGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [level, setLevel] = useState(0);
  const [mult, setMult] = useState(1);
  const [last, setLast] = useState<{ you: string; ai: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [started, setStarted] = useState(false);
  const [over, setOver] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const CHOICES = [
    { id: 'rock', name: '石頭', glyph: '✊' },
    { id: 'paper', name: '布', glyph: '✋' },
    { id: 'scissors', name: '剪刀', glyph: '✌' },
  ] as const;
  const BEATS: Record<string, string> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  function start() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal'); setLevel(0); setMult(1); setLast(null); setStarted(true); setOver(false);
    setMsg('出拳吧！贏一局倍率 ×2.97，平手重出。');
  }
  function throwHand(you: string) {
    if (!started || over) return;
    play('click');
    const ai = CHOICES[Math.floor(Math.random() * 3)].id;
    setLast({ you, ai });
    if (you === ai) { play('push'); setMsg('平手，重出一次，不計勝負。'); return; }
    if (BEATS[you] === ai) {
      const nm = r2(mult * 2.97);
      setMult(nm); setLevel(level + 1); play('gem');
      setMsg(`你贏了！連勝 ${level + 1} 局，倍率 ${fmtMult(nm)}，可繼續或收手。`);
    } else {
      play('lose'); setOver(true);
      setMsg(`你輸了，連勝中斷，回購 0 USDT。`);
      settle(amount, 0, `猜拳連勝 ${level} 局後輸`, false, true);
    }
  }
  function cashOut() {
    if (level === 0 || over) return;
    play('cashout');
    setMsg(`收手！連勝 ${level} 局，倍率 ${fmtMult(mult)}，回購 ${fmtMoney(amount * mult)} USDT。`);
    settle(amount, mult, `猜拳連勝 ${level} 局收手 ${fmtMult(mult)}`, true, true);
    setOver(true);
  }
  return (
    <GameShell title={spec.name} sub="贏一局 ×2.97，平手重出，輸了歸零" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        {!started || over
          ? <Btn className="w-full" onClick={start} disabled={balance < amount}>{over ? '再來一局' : '開始猜拳'} · {fmtMoney(amount)} USDT</Btn>
          : <>
            <div className="flex gap-2">
              {CHOICES.map((c) => (
                <button key={c.id} onClick={() => throwHand(c.id)} className="chip flex-1" style={{ minHeight: 52, fontSize: 18, fontWeight: 700 }}>{c.glyph} {c.name}</button>
              ))}
            </div>
            <Btn variant="ghost" className="w-full" onClick={cashOut} disabled={level === 0}>收手 · 目前 {fmtMult(mult)}（回購 {fmtMoney(amount * mult)} USDT）</Btn>
          </>}
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 16, padding: '12px 0' }}>
        <div className="surface" style={{ padding: 16, minWidth: 120, textAlign: 'center' }}>
          <div className="t-sub">你</div>
          <div style={{ fontSize: 36 }}>{last ? CHOICES.find((c) => c.id === last.you)?.glyph : '?'}</div>
        </div>
        <div className="surface" style={{ padding: 16, minWidth: 120, textAlign: 'center' }}>
          <div className="t-sub">對手</div>
          <div style={{ fontSize: 36 }}>{last ? CHOICES.find((c) => c.id === last.ai)?.glyph : '?'}</div>
        </div>
      </div>
      <div className="t-sub text-center">連勝 {level} 局 · 目前倍率 {fmtMult(mult)}</div>
    </GameShell>
  );
}

// ---------- 9. 酒吧轉盤 ----------
// 原版權重：x2 4800 / x4 2400 / x8 1200 / x16 600 / x32 300 / x64 150 / 莊家 550，
// 總權重 10000，原版期望值 0.96x；賠付 ×（0.99/0.96）校準到 0.99x。
const BARS_OUT = [
  { key: 'x2', mult: 2.06, weight: 4800, color: '#38BDF8' },
  { key: 'x4', mult: 4.13, weight: 2400, color: '#22C55E' },
  { key: 'x8', mult: 8.25, weight: 1200, color: '#A855F7' },
  { key: 'x16', mult: 16.5, weight: 600, color: '#F59E0B' },
  { key: 'x32', mult: 33, weight: 300, color: '#EF4444' },
  { key: 'x64', mult: 66, weight: 150, color: '#EAB308' },
] as const;
export function BarsGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [pick, setPick] = useState(2.06);
  const [spinning, setSpinning] = useState(false);
  const [landed, setLanded] = useState<number | null>(null);
  const [rot, setRot] = useState(0);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function spin() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('rocket'); setSpinning(true); setLanded(null);
    const total = 10000;
    let r = Math.random() * total;
    let hit = 0;
    const all = [...BARS_OUT.map((b) => ({ mult: b.mult, weight: b.weight })), { mult: 0, weight: 550 }];
    for (const o of all) { r -= o.weight; if (r < 0) { hit = o.mult; break; } }
    const idx = all.findIndex((o) => o.mult === hit);
    setRot((v) => v + 720 + idx * 51);
    window.setTimeout(() => {
      setLanded(hit); setSpinning(false);
      const win = hit === pick;
      const m = win ? hit : 0;
      if (win) setMsg(`轉盤停在 ${fmtMult(hit)}，你押中了！回購 ${fmtMoney(amount * hit)} USDT。`);
      else setMsg(`轉盤停在 ${fmtMult(hit)}，你押的是 ${fmtMult(pick)}，回購 0 USDT。`);
      settle(amount, m, win ? `酒吧轉盤押中 ${fmtMult(hit)}` : `酒吧轉盤停在 ${fmtMult(hit)}`, win, true);
    }, 1200);
  }
  return (
    <GameShell title={spec.name} sub="押一段，轉盤停在該段即中" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex flex-wrap gap-2">
          {BARS_OUT.map((b) => (
            <button key={b.key} onClick={() => setPick(b.mult)} aria-pressed={pick === b.mult} className="chip flex-1" style={{ minHeight: 44, fontWeight: 700, color: pick === b.mult ? 'var(--color-gold-100)' : undefined }}>{fmtMult(b.mult)}</button>
          ))}
        </div>
        <Btn className="w-full" onClick={spin} disabled={spinning || balance < amount}>{spinning ? '轉動中…' : `轉盤 · ${fmtMoney(amount)} USDT（押 ${fmtMult(pick)}）`}</Btn>
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0' }}>
        <div style={{
          width: 180, height: 180, borderRadius: '50%', position: 'relative',
          background: 'conic-gradient(#38BDF8 0 25%, #22C55E 0 50%, #A855F7 0 65%, #F59E0B 0 80%, #EF4444 0 90%, #EAB308 0 96%, #64748B 0 100%)',
          transform: `rotate(${rot}deg)`, transition: 'transform 1100ms cubic-bezier(0.22,1,0.36,1)',
          boxShadow: '0 18px 36px -14px rgba(0,0,0,0.85), inset 0 0 0 4px rgba(255,255,255,0.12)',
        }}>
          <div style={{ position: 'absolute', inset: '34%', borderRadius: '50%', background: '#141936', display: 'grid', placeItems: 'center', fontWeight: 800, color: 'var(--color-gold-300)' }}>
            {landed === null ? '?' : fmtMult(landed)}
          </div>
        </div>
      </div>
      <div className="t-sub text-center">你押：{fmtMult(pick)} · 停在其他段或莊家段（0x）都歸零</div>
    </GameShell>
  );
}

// ---------- 10. 幸運轉盤 ----------
// 原版 54 格：0/1.5/2/5/50（1.5x 佔多數、50x 僅 1 格），但原文結果由 server
// 選，前端只顯示；原格分佈期望值 > 1，莊家會虧，所以改用校準機率抽結果，
// 再轉到對應倍率的格：0: 58.5% · 1.5: 31.5% · 2: 7% · 5: 2.5% · 50: 0.5%，
// 期望值 0.9875x。
const WHEEL_SEGS = [0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 50];
export function WheelGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [spinning, setSpinning] = useState(false);
  const [landed, setLanded] = useState<number | null>(null);
  const [rot, setRot] = useState(0);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function spin() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('rocket'); setSpinning(true); setLanded(null);
    const r = Math.random();
    const m = r < 0.585 ? 0 : r < 0.9 ? 1.5 : r < 0.97 ? 2 : r < 0.995 ? 5 : 50;
    const idxs = WHEEL_SEGS.map((v, i) => (v === m ? i : -1)).filter((i) => i >= 0);
    const idx = idxs[Math.floor(Math.random() * idxs.length)];
    const targetAngle = 360 - (idx / 54) * 360;
    setRot((v) => v + 720 + ((targetAngle - (v % 360) + 360) % 360));
    window.setTimeout(() => {
      setLanded(m); setSpinning(false);
      if (m > 0) setMsg(`轉盤停在 ${fmtMult(m)}！回購 ${fmtMoney(amount * m)} USDT。`);
      else setMsg('轉盤停在 0x，回購 0 USDT。');
      settle(amount, m, m > 0 ? `幸運轉盤 ${fmtMult(m)}` : '幸運轉盤 0x', m > 0, true);
    }, 1300);
  }
  const segColor = (v: number) => (v === 0 ? '#374151' : v === 1.5 ? '#7FA9C9' : v === 2 ? '#22C55E' : v === 5 ? '#F59E0B' : '#EAB308');
  return (
    <GameShell title={spec.name} sub="54 格轉盤，最高 50x" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<Btn className="w-full" onClick={spin} disabled={spinning || balance < amount}>{spinning ? '轉動中…' : `轉動轉盤 · ${fmtMoney(amount)} USDT`}</Btn>}>
      <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0', position: 'relative' }}>
        <div style={{ position: 'absolute', top: -4, left: '50%', transform: 'translateX(-50%)', zIndex: 2, width: 0, height: 0, borderLeft: '10px solid transparent', borderRight: '10px solid transparent', borderTop: '16px solid var(--color-gold-300)' }} />
        <svg viewBox="-100 -100 200 200" style={{ width: 220, height: 220, transform: `rotate(${rot}deg)`, transition: 'transform 1200ms cubic-bezier(0.22,1,0.36,1)' }}>
          {WHEEL_SEGS.map((v, i) => {
            const a0 = (i / 54) * Math.PI * 2;
            const a1 = ((i + 1) / 54) * Math.PI * 2;
            const x0 = Math.sin(a0) * 96, y0 = -Math.cos(a0) * 96;
            const x1 = Math.sin(a1) * 96, y1 = -Math.cos(a1) * 96;
            return <path key={i} d={`M0 0 L${x0.toFixed(1)} ${y0.toFixed(1)} A96 96 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`} fill={segColor(v)} stroke="rgba(0,0,0,0.4)" strokeWidth="0.5" />;
          })}
          <circle r="34" fill="#141936" stroke="rgba(232,200,120,0.5)" />
        </svg>
      </div>
      <div className="t-hero-num t-num text-center" style={{ fontSize: 34 }}>{landed === null ? '—' : fmtMult(landed)}</div>
      <div className="t-sub text-center">0x 58.5% · 1.5x 31.5% · 2x 7% · 5x 2.5% · 50x 0.5%</div>
    </GameShell>
  );
}

// ---------- 11. 安達巴哈 ----------
// 原版：中間一張牌，輪流往安達/巴哈發牌，先出現同點者贏。單副牌實測
// P(安達)=51.36%、P(巴哈)=48.64%，賠付 1.93x / 2.04x 校準到期望值約 0.99x。
export function AndarBaharGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [side, setSide] = useState<'andar' | 'bahar'>('andar');
  const [mid, setMid] = useState<PCard | null>(null);
  const [andar, setAndar] = useState<PCard[]>([]);
  const [bahar, setBahar] = useState<PCard[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const pay = side === 'andar' ? 1.93 : 2.04;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal'); setBusy(true);
    const deck = shuffledDeck();
    const m = deck.pop()!;
    setMid(m); setAndar([]); setBahar([]);
    setMsg(`中間牌 ${rankLabel(m.rank)}，開始發牌，先出同點者贏。`);
    const a: PCard[] = []; const b: PCard[] = [];
    let i = 0; let winner: 'andar' | 'bahar' | null = null;
    const t = window.setInterval(() => {
      const c = deck.pop()!;
      if (i % 2 === 0) { a.push(c); setAndar([...a]); } else { b.push(c); setBahar([...b]); }
      play('flip');
      if (c.rank === m.rank) {
        winner = i % 2 === 0 ? 'andar' : 'bahar';
        window.clearInterval(t);
        window.setTimeout(() => {
          setBusy(false);
          const win = winner === side;
          const mult = win ? pay : 0;
          setMsg(win
            ? `${winner === 'andar' ? '安達' : '巴哈'}先出 ${rankLabel(m.rank)}，你押中了！回購倍率 ${fmtMult(pay)}，回購 ${fmtMoney(amount * pay)} USDT。`
            : `${winner === 'andar' ? '安達' : '巴哈'}先出 ${rankLabel(m.rank)}，你押的是${side === 'andar' ? '安達' : '巴哈'}，回購 0 USDT。`);
          settle(amount, mult, win ? `安達巴哈押中 ${winner === 'andar' ? '安達' : '巴哈'} ${fmtMult(pay)}` : '安達巴哈沒押中', win, true);
        }, 500);
      }
      i++;
      if (i > 51) window.clearInterval(t);
    }, 320);
  }
  return (
    <GameShell title={spec.name} sub="中間牌定點數，先出同點者贏" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex gap-2">
          <button onClick={() => setSide('andar')} aria-pressed={side === 'andar'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>安達 · 1.93x</button>
          <button onClick={() => setSide('bahar')} aria-pressed={side === 'bahar'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>巴哈 · 2.04x</button>
        </div>
        <Btn className="w-full" onClick={playGame} disabled={busy || balance < amount}>{busy ? '發牌中…' : `發牌 · ${fmtMoney(amount)} USDT`}</Btn>
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', padding: '6px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="t-sub">中間牌</span>
          {mid ? <CardView c={mid} /> : <CardBack />}
        </div>
        <div style={{ width: '100%' }}>
          <div className="t-sub" style={{ marginBottom: 6 }}>安達</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minHeight: 62 }}>
            {andar.length === 0 ? <span className="t-sub">—</span> : andar.map((c, i) => <CardView key={i} c={c} small />)}
          </div>
        </div>
        <div style={{ width: '100%' }}>
          <div className="t-sub" style={{ marginBottom: 6 }}>巴哈</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minHeight: 62 }}>
            {bahar.length === 0 ? <span className="t-sub">—</span> : bahar.map((c, i) => <CardView key={i} c={c} small />)}
          </div>
        </div>
      </div>
    </GameShell>
  );
}

// ---------- 12. 龍虎鬥 ----------
// 原版：龍虎各一張比大，和局退還龍虎下注，押和賠率更高。單副牌：
// P(和)=3/51=5.88%，龍虎各勝 47.06%；龍虎贏付 1.98x（期望值 0.9906x），
// 押和 16.83x（期望值約 0.99x）。
export function DragonTigerGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [bet, setBet] = useState<'dragon' | 'tiger' | 'tie'>('dragon');
  const [dragon, setDragon] = useState<PCard | null>(null);
  const [tiger, setTiger] = useState<PCard | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal'); setBusy(true);
    const deck = shuffledDeck();
    const d = deck.pop()!; const t = deck.pop()!;
    setDragon(d); setTiger(t);
    window.setTimeout(() => {
      setBusy(false);
      const dv = d.rank; const tv = t.rank;
      let mult = 0; let result = ''; let win = false;
      if (dv === tv) {
        if (bet === 'tie') { mult = 16.83; win = true; result = `和局！押和中了 ${fmtMult(16.83)}，回購 ${fmtMoney(amount * 16.83)} USDT。`; }
        else { mult = 1; win = true; result = `和局，${bet === 'dragon' ? '龍' : '虎'}注退回 1.00x。`; }
      } else if (dv > tv) {
        win = bet === 'dragon'; mult = win ? 1.98 : 0;
        result = win ? `龍 ${rankLabel(dv)} 大於虎 ${rankLabel(tv)}，你押中龍！回購 ${fmtMoney(amount * 1.98)} USDT。` : `龍 ${rankLabel(dv)} 大於虎 ${rankLabel(tv)}，回購 0 USDT。`;
      } else {
        win = bet === 'tiger'; mult = win ? 1.98 : 0;
        result = win ? `虎 ${rankLabel(tv)} 大於龍 ${rankLabel(dv)}，你押中虎！回購 ${fmtMoney(amount * 1.98)} USDT。` : `虎 ${rankLabel(tv)} 大於龍 ${rankLabel(dv)}，回購 0 USDT。`;
      }
      setMsg(result);
      settle(amount, mult, `龍虎鬥 ${bet === 'dragon' ? '龍' : bet === 'tiger' ? '虎' : '和'} · ${rankLabel(dv)} vs ${rankLabel(tv)}`, win, true);
    }, 600);
  }
  return (
    <GameShell title={spec.name} sub="龍虎各一張比大，和局退還龍虎注" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex gap-2">
          <button onClick={() => setBet('dragon')} aria-pressed={bet === 'dragon'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>龍 · 1.98x</button>
          <button onClick={() => setBet('tie')} aria-pressed={bet === 'tie'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>和 · 16.83x</button>
          <button onClick={() => setBet('tiger')} aria-pressed={bet === 'tiger'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>虎 · 1.98x</button>
        </div>
        <Btn className="w-full" onClick={playGame} disabled={busy || balance < amount}>{busy ? '發牌中…' : `發牌 · ${fmtMoney(amount)} USDT`}</Btn>
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 20, padding: '10px 0' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="t-sub" style={{ marginBottom: 8 }}>龍</div>
          {dragon ? <CardView c={dragon} /> : <CardBack />}
        </div>
        <div style={{ textAlign: 'center' }}>
          <div className="t-sub" style={{ marginBottom: 8 }}>虎</div>
          {tiger ? <CardView c={tiger} /> : <CardBack />}
        </div>
      </div>
      <div className="t-sub text-center">A 最小，K 最大 · 同點為和局</div>
    </GameShell>
  );
}

// ---------- 13. 百家樂 ----------
// 正規 8 副牌標準規則：閒 0–5 補牌、6–7 停牌；莊按閒家第三張補牌表。
// 賠付用標準表：閒 2.00x · 莊 1.95x（5% 佣金）· 和 9.00x；和局閒/莊注退回。
// 標準期望值：閒 98.76% · 莊 98.94% · 和 85.68%（和是標準的爛注，如實顯示）。
function baccaratValue(cards: PCard[]): number {
  let t = 0;
  for (const c of cards) t += c.rank >= 10 ? 0 : c.rank;
  return t % 10;
}
export function BaccaratGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [bet, setBet] = useState<'player' | 'banker' | 'tie'>('player');
  const [player, setPlayer] = useState<PCard[]>([]);
  const [banker, setBanker] = useState<PCard[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal'); setBusy(true);
    const deck: PCard[] = [];
    for (let d = 0; d < 8; d++) deck.push(...shuffledDeck());
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    let p = 0; const draw = () => deck[p++];
    const pl = [draw(), draw()]; const bk = [draw(), draw()];
    setPlayer([...pl]); setBanker([...bk]);
    const pv = baccaratValue(pl); const bv = baccaratValue(bk);
    let third: PCard | null = null;
    if (pv < 8 && bv < 8) {
      if (pv <= 5) { third = draw(); pl.push(third); }
      const thirdVal = third ? (third.rank >= 10 ? 0 : third.rank) : -1;
      // 莊家補牌：閒家不補時看莊家點數（0–5 補）；閒家補牌時看第三張牌面
      const bDraw = third === null
        ? bv <= 5
        : bv <= 2 || (bv === 3 && thirdVal !== 8) || (bv === 4 && thirdVal >= 2 && thirdVal <= 7) || (bv === 5 && thirdVal >= 4 && thirdVal <= 7) || (bv === 6 && (thirdVal === 6 || thirdVal === 7));
      if (bDraw) bk.push(draw());
    }
    setPlayer([...pl]); setBanker([...bk]);
    window.setTimeout(() => {
      setBusy(false);
      const fv = baccaratValue(pl); const fb = baccaratValue(bk);
      let mult = 0; let win = false; let result = '';
      const score = `閒 ${fv} 點 · 莊 ${fb} 點`;
      if (fv === fb) {
        if (bet === 'tie') { mult = 9; win = true; result = `${score}，和局！押和中了 9.00x，回購 ${fmtMoney(amount * 9)} USDT。`; }
        else { mult = 1; win = true; result = `${score}，和局，${bet === 'player' ? '閒' : '莊'}注退回 1.00x。`; }
      } else if (fv > fb) {
        win = bet === 'player'; mult = win ? 2 : 0;
        result = `${score}，閒贏。` + (win ? ` 回購 ${fmtMoney(amount * 2)} USDT。` : ' 回購 0 USDT。');
      } else {
        win = bet === 'banker'; mult = win ? 1.95 : 0;
        result = `${score}，莊贏。` + (win ? ` 回購 ${fmtMoney(amount * 1.95)} USDT（含 5% 佣金）。` : ' 回購 0 USDT。');
      }
      setMsg(result);
      settle(amount, mult, `百家樂 ${bet === 'player' ? '閒' : bet === 'banker' ? '莊' : '和'} · ${score}`, win, true);
    }, 700);
  }
  return (
    <GameShell title={spec.name} sub="8 副牌標準規則，閒/莊/和三選一" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex gap-2">
          <button onClick={() => setBet('player')} aria-pressed={bet === 'player'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>閒 · 2.00x</button>
          <button onClick={() => setBet('banker')} aria-pressed={bet === 'banker'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>莊 · 1.95x</button>
          <button onClick={() => setBet('tie')} aria-pressed={bet === 'tie'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>和 · 9.00x</button>
        </div>
        <Btn className="w-full" onClick={playGame} disabled={busy || balance < amount}>{busy ? '發牌中…' : `發牌 · ${fmtMoney(amount)} USDT`}</Btn>
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '6px 0' }}>
        <div>
          <div className="t-sub" style={{ marginBottom: 6 }}>閒家 {player.length ? `· ${baccaratValue(player)} 點` : ''}</div>
          <div style={{ display: 'flex', gap: 6 }}>{player.length === 0 ? <CardBack small /> : player.map((c, i) => <CardView key={i} c={c} small />)}</div>
        </div>
        <div>
          <div className="t-sub" style={{ marginBottom: 6 }}>莊家 {banker.length ? `· ${baccaratValue(banker)} 點` : ''}</div>
          <div style={{ display: 'flex', gap: 6 }}>{banker.length === 0 ? <CardBack small /> : banker.map((c, i) => <CardView key={i} c={c} small />)}</div>
        </div>
      </div>
      <div className="t-sub text-center">閒 0–5 補牌 · 莊按補牌表 · 和局閒/莊注退回</div>
    </GameShell>
  );
}

// ---------- 14. 紅狗 ----------
// 標準紅狗：先發兩張，對子/連牌退回；否則看間隔，第三張落在中間即贏。
// 間隔 1 → 6.95x · 2 → 5.79x · 3 → 3.48x · 4+ → 2.32x
// （精確枚舉 52×51 副牌模型校準，期望值 0.9901x）。
const REDDOG_PAY: Record<number, number> = { 1: 6.95, 2: 5.79, 3: 3.48 };
export function RedDogGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [cards, setCards] = useState<PCard[]>([]);
  const [third, setThird] = useState<PCard | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const spread = cards.length === 2 ? Math.abs(cards[0].rank - cards[1].rank) - 1 : -1;
  const pay = spread > 0 ? (REDDOG_PAY[spread] ?? 2.32) : 0;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal'); setBusy(true); setThird(null);
    const deck = shuffledDeck();
    const a = deck.pop()!; const b = deck.pop()!;
    setCards([a, b]);
    window.setTimeout(() => {
      if (a.rank === b.rank || Math.abs(a.rank - b.rank) === 1) {
        setBusy(false);
        setMsg(a.rank === b.rank ? '對子，退回 1.00x。' : '連牌，退回 1.00x。');
        settle(amount, 1, '紅狗對子/連牌退回', true, true);
        return;
      }
      const t = deck.pop()!;
      setThird(t);
      window.setTimeout(() => {
        setBusy(false);
        const lo = Math.min(a.rank, b.rank); const hi = Math.max(a.rank, b.rank);
        const win = t.rank > lo && t.rank < hi;
        const mult = win ? pay : 0;
        setMsg(win
          ? `第三張 ${rankLabel(t.rank)} 落在 ${rankLabel(lo)}–${rankLabel(hi)} 之間，間隔 ${spread}，贏 ${fmtMult(pay)}，回購 ${fmtMoney(amount * pay)} USDT。`
          : `第三張 ${rankLabel(t.rank)} 沒落在 ${rankLabel(lo)}–${rankLabel(hi)} 之間，回購 0 USDT。`);
        settle(amount, mult, `紅狗間隔 ${spread} · 第三張 ${rankLabel(t.rank)}`, win, true);
      }, 500);
    }, 600);
  }
  return (
    <GameShell title={spec.name} sub="第三張落在兩牌之間即贏" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<Btn className="w-full" onClick={playGame} disabled={busy || balance < amount}>{busy ? '發牌中…' : `發牌 · ${fmtMoney(amount)} USDT`}</Btn>}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, padding: '10px 0' }}>
        {cards.length === 0 ? <><CardBack /><CardBack /></> : cards.map((c, i) => <CardView key={i} c={c} />)}
        <div style={{ width: 16, textAlign: 'center', alignSelf: 'center', color: 'var(--color-mist)' }}>→</div>
        {third ? <CardView c={third} /> : <CardBack />}
      </div>
      <div className="t-sub text-center">
        {spread < 0 ? '還沒發牌' : spread === 0 ? '對子或連牌，退回 1.00x' : `間隔 ${spread} · 第三張落入即贏 ${fmtMult(pay)}`}
      </div>
      <div className="t-sub text-center mt-1">間隔 1 → 6.95x · 2 → 5.79x · 3 → 3.48x · 4+ → 2.32x</div>
    </GameShell>
  );
}

// ---------- 15. 骰寶 ----------
// 原版 1% 莊家優勢模型。大/小（4–10 / 11–17，圍骰輸）1.98x；
// 指定總和賠付 = 0.99 / P(總和)；圍骰（任意三同）35.64x。
const SICBO_COUNTS: Record<number, number> = { 4: 3, 5: 6, 6: 10, 7: 15, 8: 21, 9: 25, 10: 27, 11: 27, 12: 25, 13: 21, 14: 15, 15: 10, 16: 6, 17: 3 };
export function SicboGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [bet, setBet] = useState<{ kind: 'big' | 'small' | 'total' | 'triple'; total?: number }>({ kind: 'big' });
  const [dice, setDice] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const totalPay = bet.kind === 'total' && bet.total ? r2(0.99 / (SICBO_COUNTS[bet.total] / 216)) : 0;
  const payLabel = bet.kind === 'big' || bet.kind === 'small' ? '1.98x' : bet.kind === 'triple' ? '35.64x' : fmtMult(totalPay);
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('dice'); setBusy(true);
    let n = 0;
    const t = window.setInterval(() => {
      setDice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
      n++;
      if (n > 8) {
        window.clearInterval(t);
        const d = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
        setDice(d); setBusy(false);
        const sum = d[0] + d[1] + d[2];
        const triple = d[0] === d[1] && d[1] === d[2];
        let mult = 0; let win = false; let result = `骰出 ${d.join('・')} = ${sum} 點`;
        if (bet.kind === 'big') { win = !triple && sum >= 11 && sum <= 17; mult = win ? 1.98 : 0; }
        else if (bet.kind === 'small') { win = !triple && sum >= 4 && sum <= 10; mult = win ? 1.98 : 0; }
        else if (bet.kind === 'triple') { win = triple; mult = win ? 35.64 : 0; }
        else { win = sum === bet.total; mult = win ? totalPay : 0; }
        result += win ? `，押中！回購倍率 ${fmtMult(mult)}，回購 ${fmtMoney(amount * mult)} USDT。` : '，沒押中，回購 0 USDT。';
        if (triple && (bet.kind === 'big' || bet.kind === 'small')) result += '（圍骰，大/小通殺）';
        setMsg(result);
        settle(amount, mult, `骰寶 ${sum} 點 · ${bet.kind === 'big' ? '大' : bet.kind === 'small' ? '小' : bet.kind === 'triple' ? '圍骰' : '總和 ' + bet.total}`, win, true);
      }
    }, 80);
  }
  return (
    <GameShell title={spec.name} sub="三顆骰子，大/小、總和、圍骰任選" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex gap-2">
          <button onClick={() => setBet({ kind: 'small' })} aria-pressed={bet.kind === 'small'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>小 4–10 · 1.98x</button>
          <button onClick={() => setBet({ kind: 'big' })} aria-pressed={bet.kind === 'big'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>大 11–17 · 1.98x</button>
          <button onClick={() => setBet({ kind: 'triple' })} aria-pressed={bet.kind === 'triple'} className="chip flex-1" style={{ minHeight: 48, fontWeight: 700 }}>圍骰 · 35.64x</button>
        </div>
        <div className="flex flex-wrap gap-2">
          {[4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((t) => (
            <button key={t} onClick={() => setBet({ kind: 'total', total: t })} aria-pressed={bet.kind === 'total' && bet.total === t} className="chip" style={{ minHeight: 40, minWidth: 48, fontWeight: 600 }}>
              {t} · {fmtMult(r2(0.99 / (SICBO_COUNTS[t] / 216)))}
            </button>
          ))}
        </div>
        <Btn className="w-full" onClick={playGame} disabled={busy || balance < amount}>{busy ? '擲骰中…' : `擲骰 · ${fmtMoney(amount)} USDT（${bet.kind === 'big' ? '大' : bet.kind === 'small' ? '小' : bet.kind === 'triple' ? '圍骰' : '總和 ' + bet.total} · ${payLabel}）`}</Btn>
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 12, padding: '14px 0' }}>
        {dice.length === 0 ? [0, 1, 2].map((i) => (
          <div key={i} style={{ width: 56, height: 56, borderRadius: 14, background: 'rgba(255,255,255,0.06)', display: 'grid', placeItems: 'center', fontSize: 26, color: 'var(--color-mist)' }}>?</div>
        )) : dice.map((d, i) => (
          <div key={i} style={{ width: 56, height: 56, borderRadius: 14, background: 'linear-gradient(155deg,#232A4F,#141936)', boxShadow: 'inset 0 0 0 1px rgba(232,200,120,0.45)', display: 'grid', placeItems: 'center', fontSize: 28, fontWeight: 800 }}>{d}</div>
        ))}
      </div>
      <div className="t-sub text-center">{dice.length ? `總和 ${dice[0] + dice[1] + dice[2]} 點` : '還沒擲骰'} · 圍骰時大/小通殺</div>
    </GameShell>
  );
}

// ---------- 16. 基諾 ----------
// 原版：1–40 選 1–10 個號，開 10 個號，莊家優勢 ~1%。本版固定選 10 個號，
// 賠付表以超幾何分佈校準：3 中 0.05x · 4 中 0.50x · 5 中 11x · 6 中 46x ·
// 7 中 190x · 8 中 600x · 9 中 3000x · 10 中 10000x，期望值約 0.99x。
const KENO_PAY: Record<number, number> = { 3: 0.05, 4: 0.5, 5: 11, 6: 46, 7: 190, 8: 600, 9: 3000, 10: 10000 };
export function KenoGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [picks, setPicks] = useState<number[]>([]);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function toggle(n: number) {
    if (busy) return;
    setPicks((p) => (p.includes(n) ? p.filter((x) => x !== n) : p.length >= 10 ? p : [...p, n]));
  }
  function quickPick() {
    const all = Array.from({ length: 40 }, (_, i) => i + 1);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    setPicks(all.slice(0, 10).sort((a, b) => a - b));
  }
  function playGame() {
    if (picks.length !== 10) { setMsg('請先選滿 10 個號碼。'); return; }
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('dice'); setBusy(true);
    const all = Array.from({ length: 40 }, (_, i) => i + 1);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    const d = all.slice(0, 10).sort((a, b) => a - b);
    setDrawn(d);
    window.setTimeout(() => {
      setBusy(false);
      const hits = picks.filter((n) => d.includes(n)).length;
      const mult = KENO_PAY[hits] ?? 0;
      const win = mult > 0;
      setMsg(win ? `中 ${hits} 個號！倍率 ${fmtMult(mult)}，回購 ${fmtMoney(amount * mult)} USDT。` : `中 ${hits} 個號，沒到賠付門檻，回購 0 USDT。`);
      settle(amount, mult, `基諾中 ${hits} 個號 ${fmtMult(mult)}`, win, true);
    }, 600);
  }
  return (
    <GameShell title={spec.name} sub="1–40 選 10 個號，開 10 個號對獎" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex gap-2">
          <Btn variant="ghost" className="flex-1" onClick={quickPick}>隨機選號</Btn>
          <Btn variant="ghost" className="flex-1" onClick={() => setPicks([])}>清除</Btn>
        </div>
        <Btn className="w-full" onClick={playGame} disabled={busy || picks.length !== 10 || balance < amount}>{busy ? '開獎中…' : `開獎 · ${fmtMoney(amount)} USDT（已選 ${picks.length}/10）`}</Btn>
        <p className="t-sub" style={{ fontSize: 12 }}>中 3 個 0.05x · 4 個 0.50x · 5 個 11x · 6 個 46x · 7 個 190x · 8 個 600x · 9 個 3000x · 10 個 10000x</p>
      </>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 6 }}>
        {Array.from({ length: 40 }, (_, i) => i + 1).map((n) => {
          const picked = picks.includes(n);
          const hit = drawn.includes(n) && picked;
          const missed = drawn.includes(n) && !picked;
          return (
            <button
              key={n} onClick={() => toggle(n)} disabled={busy}
              style={{
                aspectRatio: '1', borderRadius: 10, border: 0, fontWeight: 700, fontSize: 14,
                background: hit ? '#7CC4A4' : picked ? 'rgba(232,200,120,0.25)' : missed ? 'rgba(224,128,111,0.25)' : 'rgba(255,255,255,0.06)',
                color: hit || picked ? '#17120A' : missed ? '#E0806F' : 'var(--color-moon)',
                boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.12)',
              }}
            >{n}</button>
          );
        })}
      </div>
      <div className="t-sub text-center mt-2">{drawn.length ? `開出：${drawn.join('、')} · 中 ${picks.filter((n) => drawn.includes(n)).length} 個` : '點數字選號，選滿 10 個開獎'}</div>
    </GameShell>
  );
}

// ---------- 17. 鑽石連線 ----------
// 原版：發 7 顆寶石，按同種最多顆數賠付。6 種寶石均勻出現，
// 最多顆數分佈：3 顆 43.68% · 4 顆 9.33% · 5 顆 1.12% · 6 顆 0.08% · 7 顆 0.002%，
// 賠付 3→1.48x · 4→2.90x · 5→5.00x · 6→20x · 7→100x，期望值約 0.99x。
const GEMS = [
  { name: '紅寶', glyph: '◆', color: '#E0806F' },
  { name: '藍寶', glyph: '●', color: '#7FA9C9' },
  { name: '綠寶', glyph: '▲', color: '#7CC4A4' },
  { name: '金寶', glyph: '★', color: '#E8C878' },
  { name: '紫寶', glyph: '⬢', color: '#A79BD8' },
  { name: '白寶', glyph: '■', color: '#F2F0E8' },
];
const DIAMOND_PAY: Record<number, number> = { 3: 1.48, 4: 2.9, 5: 5, 6: 20, 7: 100 };
export function DiamondsGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [gems, setGems] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('gem'); setBusy(true);
    const g = Array.from({ length: 7 }, () => Math.floor(Math.random() * 6));
    setGems(g);
    window.setTimeout(() => {
      setBusy(false);
      const counts = new Map<number, number>();
      g.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1));
      const top = Math.max(...counts.values());
      const topGem = [...counts.entries()].find(([, v]) => v === top)![0];
      const mult = DIAMOND_PAY[top] ?? 0;
      const win = mult > 0;
      setMsg(win
        ? `最多 ${top} 顆${GEMS[topGem].name}！倍率 ${fmtMult(mult)}，回購 ${fmtMoney(amount * mult)} USDT。`
        : `最多只有 ${top} 顆相同寶石，回購 0 USDT。`);
      settle(amount, mult, `鑽石最多 ${top} 顆 ${fmtMult(mult)}`, win, true);
    }, 500);
  }
  return (
    <GameShell title={spec.name} sub="發 7 顆寶石，同種越多倍率越高" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<Btn className="w-full" onClick={playGame} disabled={busy || balance < amount}>{busy ? '發寶石中…' : `發 7 顆寶石 · ${fmtMoney(amount)} USDT`}</Btn>}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap', padding: '14px 0' }}>
        {gems.length === 0 ? Array.from({ length: 7 }, (_, i) => (
          <div key={i} style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(255,255,255,0.06)', display: 'grid', placeItems: 'center', fontSize: 20, color: 'var(--color-mist)' }}>?</div>
        )) : gems.map((g, i) => (
          <div key={i} style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(255,255,255,0.06)', display: 'grid', placeItems: 'center', fontSize: 24, color: GEMS[g].color }}>{GEMS[g].glyph}</div>
        ))}
      </div>
      <div className="t-sub text-center">3 連 1.48x · 4 連 2.90x · 5 連 5.00x · 6 連 20.00x · 7 連 100.00x</div>
    </GameShell>
  );
}

// ---------- 18. 輪盤 ----------
// 歐式單零標準賠付：紅/黑、單/雙、大/小 2.00x · 一打 3.00x · 單號 36.00x，
// 期望值恆為 18/37×2 = 36/37 = 97.30%，不亂改。
const RED_NUMS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export function RouletteGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [bet, setBet] = useState<{ kind: 'red' | 'black' | 'even' | 'odd' | 'low' | 'high' | 'dozen' | 'straight'; num?: number; dozen?: number }>({ kind: 'red' });
  const [num, setNum] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  const pay = bet.kind === 'straight' ? 36 : bet.kind === 'dozen' ? 3 : 2;
  function playGame() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('rocket'); setSpinning(true); setNum(null);
    let n = 0;
    const t = window.setInterval(() => {
      setNum(Math.floor(Math.random() * 37));
      n++;
      if (n > 14) {
        window.clearInterval(t);
        const r = Math.floor(Math.random() * 37);
        setNum(r); setSpinning(false);
        let win = false;
        if (bet.kind === 'red') win = RED_NUMS.has(r);
        else if (bet.kind === 'black') win = r !== 0 && !RED_NUMS.has(r);
        else if (bet.kind === 'even') win = r !== 0 && r % 2 === 0;
        else if (bet.kind === 'odd') win = r % 2 === 1;
        else if (bet.kind === 'low') win = r >= 1 && r <= 18;
        else if (bet.kind === 'high') win = r >= 19 && r <= 36;
        else if (bet.kind === 'dozen') win = bet.dozen === 1 ? r >= 1 && r <= 12 : bet.dozen === 2 ? r >= 13 && r <= 24 : r >= 25 && r <= 36;
        else win = r === bet.num;
        const mult = win ? pay : 0;
        const color = r === 0 ? '綠 0' : RED_NUMS.has(r) ? `紅 ${r}` : `黑 ${r}`;
        setMsg(win ? `開出${color}，押中了！倍率 ${fmtMult(pay)}，回購 ${fmtMoney(amount * pay)} USDT。` : `開出${color}，沒押中，回購 0 USDT。`);
        settle(amount, mult, `輪盤開出 ${color} · ${bet.kind}`, win, true);
      }
    }, 70);
  }
  const chipBtn = (label: string, active: boolean, onClick: () => void) => (
    <button onClick={onClick} aria-pressed={active} className="chip" style={{ minHeight: 44, minWidth: 56, fontWeight: 700 }}>{label}</button>
  );
  return (
    <GameShell title={spec.name} sub="歐式單零，紅黑 2.00x · 一打 3.00x · 單號 36.00x" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        <div className="flex flex-wrap gap-2">
          {chipBtn('紅 · 2x', bet.kind === 'red', () => setBet({ kind: 'red' }))}
          {chipBtn('黑 · 2x', bet.kind === 'black', () => setBet({ kind: 'black' }))}
          {chipBtn('單 · 2x', bet.kind === 'odd', () => setBet({ kind: 'odd' }))}
          {chipBtn('雙 · 2x', bet.kind === 'even', () => setBet({ kind: 'even' }))}
          {chipBtn('小 · 2x', bet.kind === 'low', () => setBet({ kind: 'low' }))}
          {chipBtn('大 · 2x', bet.kind === 'high', () => setBet({ kind: 'high' }))}
        </div>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3].map((d) => chipBtn(`第${d}打 · 3x`, bet.kind === 'dozen' && bet.dozen === d, () => setBet({ kind: 'dozen', dozen: d })))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 4 }}>
          {Array.from({ length: 37 }, (_, i) => i).map((n) => (
            <button key={n} onClick={() => setBet({ kind: 'straight', num: n })} aria-pressed={bet.kind === 'straight' && bet.num === n}
              style={{
                minHeight: 36, borderRadius: 8, border: 0, fontWeight: 700, fontSize: 13,
                background: bet.kind === 'straight' && bet.num === n ? 'rgba(232,200,120,0.3)' : n === 0 ? 'rgba(124,196,164,0.2)' : RED_NUMS.has(n) ? 'rgba(224,128,111,0.2)' : 'rgba(255,255,255,0.06)',
                color: 'var(--color-moon)',
              }}>{n}</button>
          ))}
        </div>
        <Btn className="w-full" onClick={playGame} disabled={spinning || balance < amount}>{spinning ? '轉動中…' : `轉動輪盤 · ${fmtMoney(amount)} USDT（${fmtMult(pay)}）`}</Btn>
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0' }}>
        <div style={{
          width: 150, height: 150, borderRadius: '50%', display: 'grid', placeItems: 'center',
          background: 'radial-gradient(circle at 50% 35%, #232A4F, #0D1022)',
          boxShadow: 'inset 0 0 0 2px rgba(232,200,120,0.45), 0 16px 30px -12px rgba(0,0,0,0.8)',
          fontSize: 44, fontWeight: 800,
          color: num === null ? 'var(--color-mist)' : num === 0 ? '#7CC4A4' : RED_NUMS.has(num) ? '#E0806F' : '#F2F0E8',
        }}>
          {num === null ? '?' : num}
        </div>
      </div>
      <div className="t-sub text-center">{spinning ? '轉動中…' : num === null ? '還沒轉動' : `開出 ${num === 0 ? '綠 0' : RED_NUMS.has(num) ? '紅 ' + num : '黑 ' + num}`}</div>
    </GameShell>
  );
}

// ---------- 19. 視訊撲克 ----------
// Jacks or Better，9/6 滿付表（正規標準）：皇家同花順 250 · 同花順 50 ·
// 四條 25 · 葫蘆 9 · 同花 6 · 順子 4 · 三條 3 · 兩對 2 · 一對 J+ 1。
// 最佳策略 RTP 99.54%。
const VP_PAY: Record<string, number> = { '皇家同花順': 250, '同花順': 50, '四條': 25, '葫蘆': 9, '同花': 6, '順子': 4, '三條': 3, '兩對': 2, '一對 J+': 1 };
function vpEvaluate(cards: PCard[]): { name: string; mult: number } {
  const ranks = cards.map((c) => c.rank).sort((a, b) => a - b);
  const suits = cards.map((c) => c.suit);
  const flush = suits.every((s) => s === suits[0]);
  const uniq = [...new Set(ranks)];
  const isSeq = uniq.length === 5 && (ranks[4] - ranks[0] === 4 || (ranks[0] === 1 && ranks[1] === 10 && ranks[4] === 13));
  const royal = isSeq && flush && ranks[0] === 1 && ranks[4] === 13;
  const counts = new Map<number, number>();
  ranks.forEach((r) => counts.set(r, (counts.get(r) ?? 0) + 1));
  const groups = [...counts.values()].sort((a, b) => b - a);
  if (royal) return { name: '皇家同花順', mult: 250 };
  if (isSeq && flush) return { name: '同花順', mult: 50 };
  if (groups[0] === 4) return { name: '四條', mult: 25 };
  if (groups[0] === 3 && groups[1] === 2) return { name: '葫蘆', mult: 9 };
  if (flush) return { name: '同花', mult: 6 };
  if (isSeq) return { name: '順子', mult: 4 };
  if (groups[0] === 3) return { name: '三條', mult: 3 };
  if (groups[0] === 2 && groups[1] === 2) return { name: '兩對', mult: 2 };
  if (groups[0] === 2) {
    const pairRank = [...counts.entries()].find(([, v]) => v === 2)![0];
    if (pairRank === 1 || pairRank >= 11) return { name: '一對 J+', mult: 1 };
  }
  return { name: '無賠付牌型', mult: 0 };
}
export function VideoPokerGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [hand, setHand] = useState<PCard[]>([]);
  const [held, setHeld] = useState<boolean[]>([false, false, false, false, false]);
  const [phase, setPhase] = useState<'idle' | 'hold' | 'done'>('idle');
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function deal() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('deal');
    const deck = shuffledDeck();
    setHand(deck.slice(0, 5));
    setHeld([false, false, false, false, false]);
    setPhase('hold');
    setMsg('選要保留的牌，再按換牌。');
  }
  function draw() {
    if (phase !== 'hold') return;
    play('flip');
    const deck = shuffledDeck().filter((c) => !hand.some((h) => h.rank === c.rank && h.suit === c.suit));
    let di = 0;
    const nh = hand.map((c, i) => (held[i] ? c : deck[di++]));
    setHand(nh); setPhase('done');
    const ev = vpEvaluate(nh);
    const win = ev.mult > 0;
    setMsg(win ? `${ev.name}！倍率 ${fmtMult(ev.mult)}，回購 ${fmtMoney(amount * ev.mult)} USDT。` : `${ev.name}，回購 0 USDT。`);
    settle(amount, ev.mult, `視訊撲克 ${ev.name} ${fmtMult(ev.mult)}`, win, true);
  }
  return (
    <GameShell title={spec.name} sub="Jacks or Better，選牌保留再換牌" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<>
        {phase === 'idle' || phase === 'done'
          ? <Btn className="w-full" onClick={deal} disabled={balance < amount}>發牌 · {fmtMoney(amount)} USDT</Btn>
          : <Btn className="w-full" onClick={draw}>換牌</Btn>}
        <p className="t-sub" style={{ fontSize: 12 }}>皇家同花順 250x · 同花順 50x · 四條 25x · 葫蘆 9x · 同花 6x · 順子 4x · 三條 3x · 兩對 2x · 一對 J+ 1x</p>
      </>}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap', padding: '10px 0' }}>
        {hand.length === 0 ? Array.from({ length: 5 }, (_, i) => <CardBack key={i} />) : hand.map((c, i) => (
          <button key={i} onClick={() => { if (phase === 'hold') { const h = [...held]; h[i] = !h[i]; setHeld(h); } }}
            disabled={phase !== 'hold'}
            style={{ background: 'none', border: 0, padding: 0, opacity: phase === 'hold' && held[i] ? 1 : phase === 'hold' ? 0.75 : 1, transform: phase === 'hold' && held[i] ? 'translateY(-8px)' : 'none', transition: 'transform 150ms ease', position: 'relative' }}>
            <CardView c={c} />
            {phase === 'hold' && held[i] ? <span style={{ position: 'absolute', left: '50%', bottom: -18, transform: 'translateX(-50%)', fontSize: 11, fontWeight: 700, color: 'var(--color-gold-300)' }}>保留</span> : null}
          </button>
        ))}
      </div>
      <div className="t-sub text-center">{hand.length ? (phase === 'done' ? vpEvaluate(hand).name : '點牌切換保留') : '還沒發牌'} · 付表見下方（Jacks or Better 9/6）</div>
      <div className="t-sub text-center mt-1">付表：{Object.entries(VP_PAY).map(([k, v]) => `${k} ${v}x`).join(' · ')}</div>
    </GameShell>
  );
}

// ---------- 20. 老虎機 ----------
// 原版 5 軸 3 行、10 條中獎線，結果由後端出，前端只換皮；付表見 slot.js。
// 本版本地 RNG：轉軸權重 櫻桃 30% · 檸檬 25% · 橘子 18% · 鈴鐺 12% ·
// 星星 8% · 七 5% · 鑽石 2%，付表按原表 ×1.2059 校準到期望值約 0.99x。
const SLOT_SYMS = [
  { key: 'cherry', glyph: '●', color: '#E0806F', pay: [0.6, 2.41, 8.44] },
  { key: 'lemon', glyph: '●', color: '#E8C878', pay: [0.6, 2.41, 8.44] },
  { key: 'orange', glyph: '●', color: '#F59E0B', pay: [1.81, 4.82, 18.09] },
  { key: 'bell', glyph: '▲', color: '#F6E9C6', pay: [3.62, 9.65, 36.18] },
  { key: 'star', glyph: '★', color: '#E8C878', pay: [6.03, 18.09, 84.41] },
  { key: 'seven', glyph: '7', color: '#EF4444', pay: [18.09, 48.24, 192.94] },
  { key: 'diamond', glyph: '◆', color: '#7FA9C9', pay: [48.24, 192.94, 844.13] },
] as const;
const SLOT_W = [0.3, 0.25, 0.18, 0.12, 0.08, 0.05, 0.02];
const SLOT_LINES: number[][] = [[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2], [0, 0, 1, 0, 0], [2, 2, 1, 2, 2], [1, 0, 1, 2, 1], [1, 2, 1, 0, 1], [0, 1, 1, 1, 0]];
function slotPick(): number { const r = Math.random(); let a = 0; for (let i = 0; i < 7; i++) { a += SLOT_W[i]; if (r < a) return i; } return 6; }
export function SlotGame({ spec }: { spec: NewGameSpec }) {
  const { connected, balance } = useStore();
  const [amount, setAmount] = useAmount();
  const settle = useSettle(spec.name);
  const play = usePlay();
  const [grid, setGrid] = useState<number[][]>([[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [1, 0, 2]]);
  const [spinning, setSpinning] = useState(false);
  const [msg, setMsg] = useState('');
  if (!connected) return <div><PageHeader title={spec.name} sub={spec.desc} /><NeedWallet /></div>;
  function spin() {
    if (balance < amount) { setMsg('USDT 餘額不足。'); return; }
    play('dice'); setSpinning(true);
    let n = 0;
    const t = window.setInterval(() => {
      setGrid(Array.from({ length: 5 }, () => [slotPick(), slotPick(), slotPick()]));
      n++;
      if (n > 10) {
        window.clearInterval(t);
        const g = Array.from({ length: 5 }, () => [slotPick(), slotPick(), slotPick()]);
        setGrid(g); setSpinning(false);
        let total = 0; let best = '';
        for (const line of SLOT_LINES) {
          const seq = line.map((row, c) => g[c][row]);
          let run = 1;
          for (let i = 1; i < 5; i++) { if (seq[i] === seq[0]) run++; else break; }
          if (run >= 3) { const w = SLOT_SYMS[seq[0]].pay[run - 3]; total = r2(total + w); if (w > 0) best = SLOT_SYMS[seq[0]].key; }
        }
        total = r2(total);
        const win = total > 0;
        if (win) play('rare');
        setMsg(win ? `中獎！合計 ${fmtMult(total)}，回購 ${fmtMoney(amount * total)} USDT。` : '沒中獎，回購 0 USDT。');
        settle(amount, total, `老虎機合計 ${fmtMult(total)}${best ? ' · ' + best : ''}`, win, true);
      }
    }, 80);
  }
  return (
    <GameShell title={spec.name} sub="5 軸 3 行，10 條中獎線，3 連以上中獎" rtp={spec.rtp} msg={msg} amount={amount} setAmount={setAmount} balance={balance}
      action={<Btn className="w-full" onClick={spin} disabled={spinning || balance < amount}>{spinning ? '旋轉中…' : `SPIN · ${fmtMoney(amount)} USDT`}</Btn>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, padding: '8px 0' }}>
        {grid.map((col, c) => (
          <div key={c} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {col.map((s, r) => (
              <div key={r} style={{ aspectRatio: '1', borderRadius: 12, background: 'linear-gradient(155deg,#232A4F,#141936)', boxShadow: 'inset 0 0 0 1px rgba(232,200,120,0.35)', display: 'grid', placeItems: 'center', fontSize: 26, color: SLOT_SYMS[s].color, fontWeight: 800 }}>
                {SLOT_SYMS[s].glyph}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="t-sub text-center">3 連起付 · 最高鑽石 5 連 844.13x · 10 條線合計</div>
    </GameShell>
  );
}

// ---------- 路由 ----------
const GAME_COMPONENTS: Record<string, (p: { spec: NewGameSpec }) => React.ReactElement> = {
  flip: FlipGame, limbo: LimboGame, slide: SlideGame, pump: PumpGame, hilo: HiloGame,
  chicken: ChickenGame, tower: TowerGame, rps: RpsGame, bars: BarsGame, wheel: WheelGame,
  andarbahar: AndarBaharGame, dragontiger: DragonTigerGame, baccarat: BaccaratGame,
  reddog: RedDogGame, sicbo: SicboGame, keno: KenoGame, diamonds: DiamondsGame,
  roulette: RouletteGame, videopoker: VideoPokerGame, slot: SlotGame,
};

export default function NewGame({ id }: { id: Page }) {
  const spec = NEW_GAMES.find((g) => g.id === id);
  if (!spec) return null;
  const C = GAME_COMPONENTS[id];
  if (!C) return null;
  return <C spec={spec} />;
}
