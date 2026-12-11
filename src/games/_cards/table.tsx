// Card-table building blocks shared by the card games: the felt, the shoe the
// cards fly out of, animated dealt cards, overlapping hands, glass total
// chips and the printed arc text on the felt.
import { createContext, useContext, useId, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ReactElement, ReactNode, RefObject } from 'react';
import { animate } from 'motion/react';
import { fullMotionNow } from '../../lib/motion';
import { CardBack, PlayingCard } from './PlayingCard';
import type { PlayingCardData } from './PlayingCard';

// ---------- felt ----------

const NOISE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.07 0'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** Stage background for a card table, tinted from a system colour token (e.g. 'var(--sys-green)').
 *  `strength` < 1 makes the felt deeper (for loud hues such as red). */
export function feltBackground(hue: string, strength = 1): string {
  // Dark mode is already deep, so strength bites less there.
  const dk = Math.sqrt(strength);
  const mix = (light: number, dark: number) =>
    `light-dark(color-mix(in oklch, ${hue} ${Math.round(light * strength)}%, #000), color-mix(in oklch, ${hue} ${Math.round(dark * dk)}%, #000))`;
  return [
    `${NOISE} 0 0 / 180px 180px repeat`,
    `radial-gradient(130% 75% at 50% 22%, ${mix(74, 46)} 0%, transparent 72%)`,
    `radial-gradient(150% 110% at 50% 45%, transparent 52%, ${mix(40, 17)} 100%)`,
    mix(58, 31),
  ].join(', ');
}

// ---------- dealing ----------

interface DealCtx {
  shoe: RefObject<HTMLDivElement | null>;
}
const DealContext = createContext<DealCtx | null>(null);

/** Provides the shoe position to dealt cards inside. */
export function DealArea({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const shoe = useRef<HTMLDivElement>(null);
  return (
    <DealContext.Provider value={{ shoe }}>
      <div className={`deal-area ${className ?? ''}`} style={style}>
        {children}
      </div>
    </DealContext.Provider>
  );
}

/** The deck the cards are dealt from (a neat stack of backs). Place it with `style` (absolute). */
export function Shoe({ style, className, hidden }: { style?: CSSProperties; className?: string; /** Invisible origin (cards come from off the table). */ hidden?: boolean }) {
  const ctx = useContext(DealContext);
  return (
    <div ref={ctx?.shoe} className={`shoe ${className ?? ''}`} data-hidden={hidden ? '' : undefined} style={style} aria-hidden="true">
      {[3, 2, 1, 0].map((k) => (
        <div key={k} className="shoe-card" style={{ '--k': k } as CSSProperties}>
          <CardBack />
        </div>
      ))}
    </div>
  );
}

/** Resting tilt for a card so a hand looks hand-dealt, stable per card. */
export function restTilt(card: PlayingCardData | null, i: number): number {
  const seed = card ? card.rank * 7 + card.suit * 3 + i : i * 5;
  return ((seed % 5) - 2) * 0.55;
}

export interface DealtCardProps {
  card: PlayingCardData | null;
  faceUp: boolean;
  /** Fly in from the shoe when mounted (false: appear in place, e.g. resumed rounds). */
  dealt?: boolean;
  /** Seconds before the flight starts. */
  delay?: number;
  tilt?: number;
  emphasis?: 'win' | 'dim' | null;
  /** Rotate the card a quarter turn (baccarat third card). */
  sideways?: boolean;
  /** Glide in from this spot instead (a card moving to another hand, e.g. a blackjack split). */
  moveFrom?: CardBox | null;
  onLand?: () => void;
}

/** Where a card sat on screen: centre (viewport px) and width. */
export interface CardBox {
  x: number;
  y: number;
  w: number;
}

/** Screen box of the card in the hand slot `slotId` inside `root`, for `moveFrom`. */
export function cardBoxOf(root: ParentNode | null, slotId: string): CardBox | null {
  const el = root?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(slotId)}"] .dealt`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: el.offsetWidth };
}

/** A card that, on mount, flies from the shoe (face down) and turns over as it lands. */
export function DealtCard({ card, faceUp, dealt = true, delay = 0, tilt = 0, emphasis, sideways, moveFrom, onLand }: DealtCardProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const ctx = useContext(DealContext);
  const landed = useRef(!dealt);
  const rest = (sideways ? 90 : 0) + tilt;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (moveFrom && fullMotionNow()) {
      const r = el.getBoundingClientRect();
      const dx = moveFrom.x - (r.left + r.width / 2);
      const dy = moveFrom.y - (r.top + r.height / 2);
      const scale = el.offsetWidth ? moveFrom.w / el.offsetWidth : 1;
      const a = animate(el, { x: [dx, 0], y: [dy, 0], scale: [scale, 1], rotate: [rest, rest] }, { type: 'spring', visualDuration: 0.42, bounce: 0.12, delay, onComplete: () => { landed.current = true; onLand?.(); } });
      return () => {
        a.stop();
        el.style.transform = '';
      };
    }
    if (!dealt || moveFrom) {
      el.style.transform = `rotate(${rest}deg)`;
      return;
    }
    const shoe = ctx?.shoe.current;
    if (!fullMotionNow() || !shoe) {
      el.style.transform = `rotate(${rest}deg)`;
      const a = animate(el, { opacity: [0, 1] }, { duration: 0.18, delay, onComplete: () => { landed.current = true; onLand?.(); } });
      return () => a.stop();
    }
    const o = shoe.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const dx = o.left + o.width / 2 - (r.left + r.width / 2);
    const dy = o.top + o.height / 2 - (r.top + r.height / 2);
    el.style.opacity = '0';
    const a = animate(
      el,
      { x: [dx, 0], y: [dy, 0], rotate: [rest - 24, rest], scale: [0.72, 1], opacity: [1, 1] },
      { type: 'spring', visualDuration: 0.46, bounce: 0.16, delay, onComplete: () => { landed.current = true; onLand?.(); } },
    );
    // Clear the start offset so a re-run (React StrictMode in development) measures the resting spot.
    return () => {
      a.stop();
      el.style.transform = '';
    };
    // Mount-only: the flight happens once per card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Face-up cards travel face down and turn over near the end of the flight.
  return (
    <div ref={ref} className="dealt" data-sideways={sideways ? '' : undefined}>
      <FlipOnLand card={card} faceUp={faceUp} dealt={dealt} delay={delay} emphasis={emphasis ?? null} />
    </div>
  );
}

function FlipOnLand({ card, faceUp, dealt, delay, emphasis }: { card: PlayingCardData | null; faceUp: boolean; dealt: boolean; delay: number; emphasis: 'win' | 'dim' | null }) {
  const ref = useRef<HTMLDivElement>(null);
  // Start face down for a dealt face-up card, then flip after the flight is underway.
  useLayoutEffect(() => {
    const el = ref.current?.firstElementChild as HTMLElement | null;
    if (!el || !dealt || !faceUp || !fullMotionNow()) return;
    el.setAttribute('data-face', 'down');
    const t = window.setTimeout(() => el.setAttribute('data-face', 'up'), delay * 1000 + 210);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="dealt-inner">
      <PlayingCard card={card} faceUp={faceUp} emphasis={emphasis} />
    </div>
  );
}

// ---------- hands ----------

export interface HandSlot {
  /** Stable key for this card in the hand. */
  id: string;
  card: PlayingCardData | null;
  faceUp: boolean;
  /** Animate from the shoe on mount. */
  dealt?: boolean;
  delay?: number;
  emphasis?: 'win' | 'dim' | null;
  sideways?: boolean;
  /** Glide in from this spot when mounted (see DealtCard). */
  moveFrom?: CardBox | null;
}

export interface HandProps {
  slots: HandSlot[];
  /** Widest the hand may spread (CSS length, e.g. '84cqw'). */
  maxWidth?: string;
  /** Overlap step as a fraction of the card width before squeezing. */
  spread?: number;
  /** 'center' (default) or 'start' (cards pile up from the left). */
  align?: 'center' | 'start';
  className?: string;
  style?: CSSProperties;
  label?: string;
}

/** Overlapping, centred row of cards that re-spreads smoothly as cards arrive. */
export function Hand({ slots, maxWidth = '84cqw', spread = 0.56, align = 'center', className, style, label }: HandProps): ReactElement {
  const n = Math.max(1, slots.length);
  return (
    <div
      className={`hand ${className ?? ''}`}
      data-align={align}
      role="group"
      aria-label={label}
      style={{ '--n': n, '--hand-w': maxWidth, '--spread': spread, ...style } as CSSProperties}
    >
      {slots.map((s, i) => (
        <div key={s.id} className="hand-slot" data-slot={s.id} style={{ '--i': i } as CSSProperties}>
          <DealtCard card={s.card} faceUp={s.faceUp} dealt={s.dealt} delay={s.delay} tilt={restTilt(s.card, i)} emphasis={s.emphasis} sideways={s.sideways} moveFrom={s.moveFrom} />
        </div>
      ))}
    </div>
  );
}

/** Empty card outline where a hand will be dealt. */
export function CardSpot({ className, style, label }: { className?: string; style?: CSSProperties; label?: string }) {
  return (
    <div className={`card-spot ${className ?? ''}`} style={style}>
      {label ? <span>{label}</span> : null}
    </div>
  );
}

// ---------- chips & print ----------

export interface TotalChipProps {
  label?: string;
  /** Omit (or null) to show the label only. */
  value?: ReactNode;
  tone?: 'neutral' | 'win' | 'loss' | 'push' | 'accent';
  /** Side colour for neutral chips (system colour token, e.g. 'var(--sys-blue)'). */
  tint?: string;
  className?: string;
  style?: CSSProperties;
}

/** Glass capsule for a hand total or a side's points. */
export function TotalChip({ label, value, tone = 'neutral', tint, className, style }: TotalChipProps): ReactElement {
  return (
    <div className={`total-chip ${className ?? ''}`} data-tone={tone} data-tint={tint ? '' : undefined} style={{ ...(tint ? { '--chip-tint': tint } : null), ...style } as CSSProperties}>
      {label ? <span className="total-chip-label">{label}</span> : null}
      {value === null || value === undefined ? null : <span className="total-chip-value">{value}</span>}
    </div>
  );
}

/** Curved text printed on the felt (like a casino table layout). */
export function TablePrint({ text, sub, className, style }: { text: string; sub?: string; className?: string; style?: CSSProperties }): ReactElement {
  const id = `tp${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg className={`table-print ${className ?? ''}`} viewBox="0 0 320 96" style={style} aria-hidden="true" focusable="false">
      <path id={id} d="M16 22 Q160 96 304 22" fill="none" />
      <path d="M8 14 Q160 104 312 14" fill="none" className="table-print-line" />
      <text className="table-print-text">
        <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
          {text}
        </textPath>
      </text>
      {sub ? (
        <text x="160" y="84" textAnchor="middle" className="table-print-sub">
          {sub}
        </text>
      ) : null}
    </svg>
  );
}
