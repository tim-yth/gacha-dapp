import type { ReactNode } from 'react';
import { AMOUNTS, CHAINS, RARITY_META } from '../data';
import type { GameCard, Rarity } from '../data';
import { fmtCountdown, useStore } from '../store';

export function Glass({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass rounded-3xl ${className}`}>{children}</div>;
}

export function Btn({ children, onClick, disabled, variant = 'primary', className = '' }: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'ghost' | 'dark';
  className?: string;
}) {
  const base = variant === 'primary'
    ? 'btn-primary'
    : variant === 'dark'
      ? 'glass-dark'
      : 'glass btn-ghost text-stone-700';
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`${base} rounded-2xl px-5 py-3 font-semibold text-[15px] transition active:scale-95 disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}

export function RarityBadge({ rarity, size = 'md' }: { rarity: Rarity; size?: 'sm' | 'md' }) {
  const m = RARITY_META[rarity];
  return (
    <span className={`${m.color} text-white rounded-full font-bold ${size === 'sm' ? 'text-[11px] px-2 py-0.5' : 'text-xs px-2.5 py-1'}`}>
      {rarity} · {m.label}
    </span>
  );
}

export function CardArt({ card, size = 'md' }: { card: GameCard; size?: 'sm' | 'md' | 'lg' }) {
  const h = size === 'lg' ? 'h-56' : size === 'md' ? 'h-36' : 'h-24';
  const sym = size === 'lg' ? 'text-7xl' : size === 'md' ? 'text-5xl' : 'text-3xl';
  const meta = RARITY_META[card.rarity];
  return (
    <div
      className={`relative overflow-hidden rounded-2xl ring-2 ${meta.ring} ${meta.glow} ${h} flex flex-col items-center justify-center ${card.rarity === 'UR' || card.rarity === 'SSR' ? 'shine' : ''}`}
      style={{ background: card.gradient }}
    >
      <span className={`${sym} drop-shadow-lg`}>{card.symbol}</span>
      <span className="mt-2 text-white font-bold drop-shadow text-sm px-2 text-center">{card.name}</span>
      <span className="text-white/85 text-[11px]">{card.series}</span>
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
          className={`rounded-2xl px-4 py-2 text-sm font-bold transition active:scale-95 disabled:opacity-35 ${
            amount === a ? 'btn-primary text-white' : 'glass text-stone-700'
          }`}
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
      <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
      {sub ? <p className="text-sm text-stone-500 mt-1">{sub}</p> : null}
    </div>
  );
}

/** 錢包品牌 Logo：官方原始 SVG（public/assets/logos/，不改色、不重繪）。功能 icon 才用自畫 SVG。 */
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/30 backdrop-blur-sm" onClick={onClose}>
      <div className="glass rounded-t-[28px] sm:rounded-[28px] w-full max-w-sm p-5 anim-pop" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-bold mb-1">連接錢包</h3>
        <p className="text-xs text-stone-500 mb-4">選擇錢包連接，開包以錢包內的 USDT（BSC）支付。</p>
        {wallets.map((w) => (
          <button
            key={w.name}
            onClick={() => { connect(w.name); onClose(); }}
            className="w-full glass rounded-2xl px-4 py-3 mb-2 text-left active:scale-[0.98] transition flex items-center gap-3"
          >
            <img src={w.logo} alt={w.name + ' Logo'} className="w-8 h-8 shrink-0" />
            <span>
              <div className="font-bold text-[15px]">{w.name}</div>
              <div className="text-xs text-stone-500">{w.desc}</div>
            </span>
          </button>
        ))}
        <button onClick={onClose} className="w-full text-center text-sm text-stone-500 py-2">取消</button>
      </div>
    </div>
  );
}

export function RevealModal() {
  const { reveal, setReveal, sellBack, keepCard } = useStore();
  if (!reveal) return null;
  const { card, buyback, amount } = reveal;
  const big = card.rarity === 'SSR' || card.rarity === 'UR';
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => setReveal(null)}>
      <div className="glass rounded-t-[28px] sm:rounded-[28px] w-full max-w-sm p-5 anim-pop" onClick={(e) => e.stopPropagation()}>
        <div className="text-center mb-3">
          <div className="text-xs text-stone-500">開卡揭曉</div>
          <div className={`text-xl font-extrabold mt-1 ${big ? 'text-amber-600' : ''}`}>
            {big ? '🎉 恭喜！開出稀有卡' : '開出卡片'}
          </div>
        </div>
        <div className="anim-flip"><CardArt card={card} size="lg" /></div>
        <div className="flex items-center justify-between mt-3">
          <RarityBadge rarity={card.rarity} />
          <span className="text-sm text-stone-500">證書 {card.cert}</span>
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div className="glass rounded-2xl py-2"><div className="text-[11px] text-stone-500">開局金額</div><div className="font-bold">{amount} USDT</div></div>
          <div className="glass rounded-2xl py-2"><div className="text-[11px] text-stone-500">回購價</div><div className="font-bold text-amber-600">{buyback} USDT</div></div>
          <div className="glass rounded-2xl py-2"><div className="text-[11px] text-stone-500">剩餘時間</div><div className="font-bold">{fmtCountdown(reveal.expiresAt)}</div></div>
        </div>
        <p className="text-xs text-stone-500 mt-3 text-center">72 小時內可按回購價賣回；逾期 NFT 自動轉入你的錢包。</p>
        <div className="flex gap-2 mt-4">
          <Btn className="flex-1" onClick={() => sellBack(reveal.uid)}>賣回 +{buyback} USDT</Btn>
          <Btn variant="ghost" className="flex-1" onClick={() => keepCard(reveal.uid)}>保留收藏</Btn>
        </div>
        <button onClick={() => setReveal(null)} className="w-full text-center text-sm text-stone-500 py-2 mt-1">稍後在「我的收藏」決定</button>
      </div>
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
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition active:scale-95 ${
            chain === c.id ? 'btn-primary text-white' : 'glass text-stone-600'
          } ${c.live ? '' : 'opacity-60'}`}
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
    <Glass className="p-5 text-center">
      <div className="text-3xl mb-2">👛</div>
      <div className="font-bold">請先連接錢包</div>
      <p className="text-sm text-stone-500 mt-1">連接錢包後即可開局。</p>
    </Glass>
  );
}
