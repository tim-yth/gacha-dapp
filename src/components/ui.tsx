import { useEffect, useRef, useState } from 'react';
import { fmtMoney } from '../format';
import type { ReactNode } from 'react';
import { AMOUNTS, CHAINS, RARITY_META } from '../data';
import type { GameCard, Rarity } from '../data';
import { fmtCountdown, useStore } from '../store';
import { BrandMark, Icon } from './icons';
import { emblemEn, emblemMono } from './card/EmblemArt';
import { sfx } from '../sound';

/** 分組表面（iOS inset grouped）：淡底 + 髮絲線，不用玻璃模糊。 */
export function Glass({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`surface ${className}`}>{children}</div>;
}

export function Btn({ children, onClick, disabled, variant = 'primary', className = '' }: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'ghost' | 'dark';
  className?: string;
}) {
  const base = variant === 'primary' ? 'btn btn-gold' : 'btn btn-glass';
  return (
    <button onClick={onClick} disabled={disabled} className={`${base} ${className}`}>
      {children}
    </button>
  );
}

export function RarityBadge({ rarity, size = 'md' }: { rarity: Rarity; size?: 'sm' | 'md' }) {
  const m = RARITY_META[rarity];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full font-bold"
      style={{
        color: m.color,
        background: 'rgba(255,255,255,0.05)',
        boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.1)',
        fontSize: size === 'sm' ? 11 : 12,
        padding: size === 'sm' ? '3px 8px' : '4px 10px',
        letterSpacing: '0.04em',
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: m.color, display: 'inline-block' }} />
      {rarity} · {m.label}
    </span>
  );
}

/** 真實收藏卡：厚度、金邊、浮雕、反光跟指標走、SSR/UR 全息層。 */
export function CardArt({ card, size = 'md' }: { card: GameCard; size?: 'sm' | 'md' | 'lg' }) {
  const { animOn } = useStore();
  const ref = useRef<HTMLDivElement>(null);
  const meta = RARITY_META[card.rarity];
  const holo = card.rarity === 'SSR' || card.rarity === 'UR';

  function onMove(e: React.PointerEvent) {
    // 只跟滑鼠：手指觸控不傾斜，否則會攔截縱向滾動（第 7 點）
    if (e.pointerType !== 'mouse' || !animOn || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    const el = ref.current;
    el.style.setProperty('--ry', ((px - 0.5) * 20).toFixed(1) + 'deg');
    el.style.setProperty('--rx', ((0.5 - py) * 14).toFixed(1) + 'deg');
    el.style.setProperty('--mx', Math.round(px * 100) + '%');
    el.style.setProperty('--my', Math.round(py * 100) + '%');
    el.style.setProperty('--holo', Math.round(px * 360) + 'deg');
    el.style.setProperty('--glare-o', '0.9');
  }
  function onLeave() {
    if (!ref.current) return;
    const el = ref.current;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--holo', '0deg');
    el.style.setProperty('--glare-o', '0.55');
  }

  return (
    <div className="cc-wrap" style={{ width: '100%' }}>
      <div
        ref={ref}
        className="cc cc-tilt"
        data-rarity={card.rarity}
        data-size={size}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
      >
        <div className="cc-head">
          <span className="cc-rarity" style={{ color: meta.color }}>{card.rarity}</span>
          <span className="cc-cert">{card.cert}</span>
        </div>
        <div className="cc-art" style={{ background: card.gradient }}>
          <img src={'/assets/cards/' + card.id + '.svg'} alt={card.name + ' 卡面'} className="cc-emblem" draggable={false} />
        </div>
        <div className="cc-mono">{emblemMono(card.id)}</div>
        <div className="cc-foot">
          <div className="cc-name">{card.name}</div>
          <div className="cc-en">{emblemEn(card.id)}</div>
          <div className="cc-meta">
            <span>{card.series}</span>
            <span>剩餘 {card.remaining} 張</span>
          </div>
        </div>
        <div className="cc-glare" />
        {holo ? <div className="cc-holo" /> : null}
      </div>
    </div>
  );
}

/** 盈虧：已實現淨盈虧（綠正 / 紅負）＋持有卡未實現價值＋勝率，數字全取自 store，不寫死。 */
export function Pnl() {
  const { pnl, spent, earned, plays } = useStore();
  const up = pnl.net >= 0;
  return (
    <div className="surface" style={{ padding: 16, marginBottom: 16 }}>
      <div className="t-caption" style={{ color: 'var(--color-mist)', marginBottom: 10 }}>盈虧</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span className="t-hero-num t-num" style={{ fontSize: 32, color: up ? '#7CC4A4' : '#E0806F' }}>
          {up ? '+' : ''}{pnl.net} USDT
        </span>
        <span className="t-sub">已實現</span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center mt-3">
        <div><div className="t-body t-num" style={{ fontWeight: 700 }}>{fmtMoney(spent)} USDT</div><div className="t-sub">總投入</div></div>
        <div><div className="t-body t-num" style={{ fontWeight: 700 }}>{fmtMoney(earned)} USDT</div><div className="t-sub">總回購</div></div>
        <div><div className="t-body t-num" style={{ fontWeight: 700 }}>{pnl.winRate}%</div><div className="t-sub">勝率 · {plays} 局</div></div>
      </div>
      <p className="t-sub mt-3" style={{ textAlign: 'center' }}>
        持有卡未實現價值 <span className="t-num" style={{ color: 'var(--color-gold-300)', fontWeight: 700 }}>{pnl.unrealized} USDT</span>
        （賣回後才計入盈虧）
      </p>
    </div>
  );
}

export function AmountPicker({ amount, setAmount, balance }: { amount: number; setAmount: (n: number) => void; balance: number }) {
  return (
    <div className="flex flex-wrap gap-2">
      {AMOUNTS.map((a) => (
        <button
          key={a}
          onClick={() => setAmount(a)}
          disabled={a > balance}
          aria-pressed={amount === a}
          className="chip px-4 t-num"
        >
          {a} USDT
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-4">
      <h1 className="t-display">{title}</h1>
      {sub ? <p className="t-sub mt-1">{sub}</p> : null}
    </div>
  );
}

/** 錢包 Logo 見 public/assets/logos/。功能 icon 才用自畫 SVG。 */
export const WALLET_LOGOS: Record<string, string> = {
  'Binance Wallet': '/assets/logos/binance.svg',
  MetaMask: '/assets/logos/metamask.svg',
  'Trust Wallet': '/assets/logos/trustwallet.svg',
};

export function WalletModal({ onClose }: { onClose: () => void }) {
  const { connect } = useStore();
  const wallets = [
    { name: 'Binance Wallet', desc: '首發主攻 · BSC', logo: WALLET_LOGOS['Binance Wallet'] },
    { name: 'MetaMask', desc: '全部 EVM 鏈', logo: WALLET_LOGOS.MetaMask },
    { name: 'Trust Wallet', desc: 'EVM + Solana', logo: WALLET_LOGOS['Trust Wallet'] },
  ];
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet glass-strong" role="dialog" aria-label="連接錢包">
        <div className="sheet-grip" />
        <h3 className="t-title mb-1">連接錢包</h3>
        <p className="t-sub mb-4">選擇錢包連接，開包以錢包內的 USDT（BSC）支付。</p>
        {wallets.map((w) => (
          <button
            key={w.name}
            onClick={() => { connect(w.name); onClose(); }}
            className="list-row surface"
            style={{ borderRadius: 16, marginBottom: 8 }}
          >
            <span className="logo-tile">
              <img src={w.logo} alt={w.name + ' Logo'} style={{ width: 28, height: 28 }} />
            </span>
            <span style={{ flex: 1 }}>
              <span className="t-body" style={{ fontWeight: 600, display: 'block' }}>{w.name}</span>
              <span className="t-sub">{w.desc}</span>
            </span>
            <Icon name="chevron" size={18} />
          </button>
        ))}
        <button onClick={onClose} className="btn btn-glass w-full mt-2">取消</button>
      </div>
    </>
  );
}

/** 開包揭曉：先撕封包，再 3D 翻面，SSR/UR 加光暈 + 粒子 + 震動。 */
export function RevealModal() {
  const { reveal, setReveal, sellBack, keepCard, animOn } = useStore();
  const [stage, setStage] = useState<'pack' | 'torn' | 'flipped'>('pack');
  const [closing, setClosing] = useState(false);
  const uid = reveal?.uid;

  useEffect(() => {
    setStage('pack');
    setClosing(false);
  }, [uid]);

  if (!reveal) return null;
  const { card, buyback, amount } = reveal;
  const big = card.rarity === 'SSR' || card.rarity === 'UR';

  function tear() {
    if (stage !== 'pack') return;
    sfx('tear');
    setStage('torn');
    window.setTimeout(() => {
      setStage('flipped');
      sfx(big ? 'rare' : 'reveal');
      if (big && animOn && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try { navigator.vibrate(30); } catch { /* ignore */ }
      }
    }, 520);
  }

  function close() {
    setClosing(true);
    window.setTimeout(() => setReveal(null), 240);
  }

  const particles = big
    ? Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        const d = 90 + (i % 4) * 22;
        return {
          dx: Math.round(Math.cos(a) * d) + 'px',
          dy: Math.round(Math.sin(a) * d) + 'px',
          rot: (i * 67) % 360 + 'deg',
          d: (i % 5) * 60 + 'ms',
          sz: 5 + (i % 3) * 2 + 'px',
        };
      })
    : [];

  return (
    <div className="reveal-backdrop" data-closing={closing} onClick={close}>
      <div style={{ flex: 1 }} />
      <div className={`reveal-stage ${big && stage === 'flipped' ? 'shake-once' : ''}`} onClick={(e) => e.stopPropagation()}>
        {stage === 'flipped' && big ? (
          <>
            <div className="burst-glow" style={{ ['--glow' as string]: 'rgba(232,200,120,0.6)' }} />
            <div className="burst-ring" style={{ ['--glow' as string]: 'rgba(232,200,120,0.7)' }} />
            {particles.map((p, i) => (
              <span
                key={i}
                className="particle"
                style={{ ['--dx' as string]: p.dx, ['--dy' as string]: p.dy, ['--rot' as string]: p.rot, ['--d' as string]: p.d, ['--sz' as string]: p.sz }}
              >
                <Icon name="sparkle" size={8} />
              </span>
            ))}
          </>
        ) : null}
        <div className="reveal-flip" data-flipped={stage === 'flipped'} style={{ aspectRatio: '5 / 7' }}>
          <div className="reveal-face front">
            <CardArt card={card} size="lg" />
          </div>
          <div className="reveal-face">
            <div className="cc-back" style={{ width: '100%', height: '100%' }}>
              <BrandMark size={44} />
            </div>
          </div>
        </div>
        {stage !== 'flipped' ? (
          <button className="pack" data-state={stage === 'torn' ? 'gone' : 'open'} onClick={tear} aria-label="撕開卡包" style={{ background: 'none', border: 0, padding: 0 }}>
            <svg viewBox="0 0 248 346" style={{ width: '100%', display: 'block' }} aria-hidden="true">
              <defs>
                <linearGradient id="packFoil" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#232a4f" />
                  <stop offset="0.5" stopColor="#141936" />
                  <stop offset="1" stopColor="#0d1022" />
                </linearGradient>
              </defs>
              <rect x="4" y="4" width="240" height="338" rx="18" fill="url(#packFoil)" stroke="rgba(232,200,120,0.55)" strokeWidth="1.5" />
              <rect x="14" y="14" width="220" height="318" rx="12" fill="none" stroke="rgba(232,200,120,0.25)" />
              <g className="pack-strip" data-torn={stage === 'torn'}>
                <path d="M14 52 H234" stroke="rgba(232,200,120,0.8)" strokeWidth="1" strokeDasharray="6 5" />
                <path d="M222 44 l12 8 -12 8 z" fill="#E8C878" />
              </g>
              <line className="pack-tearline" data-torn={stage === 'torn'} x1="14" y1="52" x2="234" y2="52" stroke="#F6E9C6" strokeWidth="2" />
              <g transform="translate(124,150)" textAnchor="middle">
                <text fill="#F2F0E8" fontSize="30" fontWeight="700" fontFamily="Georgia, serif" letterSpacing="4">星匣</text>
                <text y="30" fill="#9AA0B5" fontSize="13" letterSpacing="6">STARBOX</text>
              </g>
              <g transform="translate(124,268)" textAnchor="middle" className="pack-hint">
                <text fill="#E8C878" fontSize="14" fontWeight="600">點一下撕開</text>
              </g>
              <rect className="pack-sheen" x="20" y="20" width="40" height="306" fill="rgba(255,255,255,0.06)" transform="skewX(-12)" />
            </svg>
          </button>
        ) : null}
      </div>
      <div className="reveal-rise" data-state={stage === 'flipped' ? 'show' : 'hidden'} style={{ maxWidth: 340, margin: '20px auto 0', width: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: 12 }}>
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開卡揭曉</div>
          <div className="t-title" style={{ marginTop: 4, color: big ? 'var(--color-gold-300)' : undefined }}>
            {big ? '開出稀有卡' : '開出卡片'}
          </div>
        </div>
        <div className="surface" style={{ padding: 16, marginBottom: 12 }}>
          <div className="flex items-center justify-between">
            <RarityBadge rarity={card.rarity} />
            <span className="t-sub t-num">{card.cert}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-3 text-center">
            <div><div className="t-sub">開局金額</div><div className="t-body t-num" style={{ fontWeight: 600 }}>{amount} USDT</div></div>
            <div><div className="t-sub">回購價</div><div className="t-body t-num" style={{ fontWeight: 600, color: 'var(--color-gold-300)' }}>{fmtMoney(buyback)} USDT</div></div>
            <div><div className="t-sub">剩餘時間</div><div className="t-body t-num" style={{ fontWeight: 600 }}>{fmtCountdown(reveal.expiresAt)}</div></div>
          </div>
          <p className="t-sub mt-3" style={{ textAlign: 'center' }}>72 小時內可按回購價賣回；逾期 NFT 自動轉入你的錢包。</p>
        </div>
        <div className="flex gap-2">
          <Btn className="flex-1" onClick={() => { sfx('coin'); sellBack(reveal.uid); }}>賣回 +{fmtMoney(buyback)} USDT</Btn>
          <Btn variant="ghost" className="flex-1" onClick={() => keepCard(reveal.uid)}>保留收藏</Btn>
        </div>
        <button onClick={close} className="btn btn-quiet w-full mt-1">稍後在「我的收藏」決定</button>
      </div>
      <div style={{ flex: 1 }} />
    </div>
  );
}

export function ChainBar() {
  const { chain, setChain } = useStore();
  return (
    <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
      {CHAINS.map((c) => (
        <button
          key={c.id}
          onClick={() => { if (c.live) setChain(c.id); }}
          aria-pressed={chain === c.id}
          className="chip px-3 t-num"
          style={{ fontSize: 13, minHeight: 36 }}
          title={c.live ? c.note : c.note + '（即將上線）'}
        >
          {c.symbol}{c.live ? '' : ' · 即將上線'}
        </button>
      ))}
    </div>
  );
}

export function NeedWallet() {
  return (
    <div className="surface p-6 text-center">
      <span className="icon-tile" style={{ margin: '0 auto 12px' }}>
        <Icon name="wallet" size={22} />
      </span>
      <div className="t-title">請先連接錢包</div>
      <p className="t-sub mt-1">連接錢包後即可開局。</p>
    </div>
  );
}
