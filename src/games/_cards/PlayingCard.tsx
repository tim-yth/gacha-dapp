// Playing-card visuals: crisp SVG faces (corner indices, classic pip layouts,
// framed court cards), the 星匣 card back, and a 3D flip between them.
// Size comes from the CSS variable --card-w (5:7 card).
import type { CSSProperties, ReactElement } from 'react';
import { t } from '../../lib/i18n';
import { isRed, SuitShape } from './suits';
import './cards.css';

/** Rank 1–13 (A = 1 … K = 13), suit 0–3 (spade, heart, diamond, club). */
export interface PlayingCardData { rank: number; suit: number }

export function rankLabel(rank: number): string {
  return rank === 1 ? 'A' : rank === 11 ? 'J' : rank === 12 ? 'Q' : rank === 13 ? 'K' : String(rank);
}

const SUIT_CARD = ['黑桃 {rank}', '紅心 {rank}', '方塊 {rank}', '梅花 {rank}'];
/** Spoken name, e.g. 「紅心 Q」. */
export function cardName(c: PlayingCardData): string {
  const key = SUIT_CARD[c.suit];
  return key ? t(key, { rank: rankLabel(c.rank) }) : rankLabel(c.rank);
}

const W = 250;
const H = 350;

function Pip({ x, y, size, suit, color, flip }: { x: number; y: number; size: number; suit: number; color: string; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${flip ? 180 : 0}) scale(${size / 100}) translate(-50 -50)`}>
      <SuitShape suit={suit} fill={color} />
    </g>
  );
}

// Pip centres for 2–10 (classic layouts). Bottom-half pips are drawn upside down.
const L = 82;
const M = 125;
const R = 168;
const T = 92;
const B = 258;
const MID = 175;
const ROW4 = [T, T + (B - T) / 3, T + ((B - T) * 2) / 3, B];
const PIPS: Record<number, [number, number][]> = {
  2: [[M, T], [M, B]],
  3: [[M, T], [M, MID], [M, B]],
  4: [[L, T], [R, T], [L, B], [R, B]],
  5: [[L, T], [R, T], [M, MID], [L, B], [R, B]],
  6: [[L, T], [R, T], [L, MID], [R, MID], [L, B], [R, B]],
  7: [[L, T], [R, T], [M, (T + MID) / 2], [L, MID], [R, MID], [L, B], [R, B]],
  8: [[L, T], [R, T], [M, (T + MID) / 2], [L, MID], [R, MID], [M, (MID + B) / 2], [L, B], [R, B]],
  9: [[L, ROW4[0]], [R, ROW4[0]], [L, ROW4[1]], [R, ROW4[1]], [M, MID], [L, ROW4[2]], [R, ROW4[2]], [L, ROW4[3]], [R, ROW4[3]]],
  10: [
    [L, ROW4[0]], [R, ROW4[0]], [M, (ROW4[0] + ROW4[1]) / 2], [L, ROW4[1]], [R, ROW4[1]],
    [L, ROW4[2]], [R, ROW4[2]], [M, (ROW4[2] + ROW4[3]) / 2], [L, ROW4[3]], [R, ROW4[3]],
  ],
};

function Index({ label, suit, color }: { label: string; suit: number; color: string }) {
  const ten = label.length > 1;
  return (
    <g>
      <text
        x={29}
        y={64}
        textAnchor="middle"
        className="pc-index"
        fill={color}
        fontSize={56}
        {...(ten ? { textLength: 50, lengthAdjust: 'spacingAndGlyphs' } : {})}
      >
        {label}
      </text>
      <Pip x={29} y={91} size={28} suit={suit} color={color} />
    </g>
  );
}

/** Court card: framed monogram — suit, large letter, suit (mirrored). */
function Court({ rank, suit, color }: { rank: number; suit: number; color: string }) {
  const letter = rankLabel(rank);
  return (
    <g>
      <rect x={68} y={62} width={114} height={226} rx={16} fill={color} fillOpacity={0.06} stroke={color} strokeOpacity={0.3} strokeWidth={2.5} />
      <rect x={75} y={69} width={100} height={212} rx={11} fill="none" stroke={color} strokeOpacity={0.14} strokeWidth={1.5} />
      <Pip x={M} y={104} size={30} suit={suit} color={color} />
      <text x={M} y={MID} dy="0.35em" textAnchor="middle" className="pc-court" fill={color} fontSize={96}>
        {letter}
      </text>
      <Pip x={M} y={246} size={30} suit={suit} color={color} flip />
    </g>
  );
}

/** Card face as SVG (250 × 350 user units). */
export function CardFace({ card }: { card: PlayingCardData }): ReactElement {
  const color = isRed(card.suit) ? 'var(--pc-red)' : 'var(--pc-black)';
  const label = rankLabel(card.rank);
  let center: ReactElement;
  if (card.rank === 1) center = <Pip x={M} y={MID} size={card.suit === 0 ? 118 : 100} suit={card.suit} color={color} />;
  else if (card.rank >= 11) center = <Court rank={card.rank} suit={card.suit} color={color} />;
  else {
    const size = card.rank >= 9 ? 37 : 41;
    center = <g>{PIPS[card.rank].map(([x, y], i) => <Pip key={i} x={x} y={y} size={size} suit={card.suit} color={color} flip={y > MID + 1} />)}</g>;
  }
  return (
    <svg className="pc-svg" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
      <rect width={W} height={H} rx={20} className="pc-paper" />
      <Index label={label} suit={card.suit} color={color} />
      <g transform={`rotate(180 ${W / 2} ${H / 2})`}>
        <Index label={label} suit={card.suit} color={color} />
      </g>
      {center}
    </svg>
  );
}

/** The 星匣 card back: brand blue, fine star lattice, box-and-star mark. */
export function CardBack(): ReactElement {
  return (
    <div className="pc-back-art">
      <svg className="pc-back-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <path d="M17 32.5v13.2a3.3 3.3 0 0 0 3.3 3.3h23.4a3.3 3.3 0 0 0 3.3-3.3V32.5" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M13 32.5h12M39 32.5h12" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M32 11.5c.9 7.6 4.4 11.1 12 12-7.6.9-11.1 4.4-12 12-.9-7.6-4.4-11.1-12-12 7.6-.9 11.1-4.4 12-12z" fill="#fff" />
      </svg>
    </div>
  );
}

export interface PlayingCardProps {
  /** null = unknown card (only the back can show). */
  card: PlayingCardData | null;
  faceUp: boolean;
  /** Visual emphasis after a round: 'win' lifts and outlines, 'dim' fades. */
  emphasis?: 'win' | 'dim' | null;
  className?: string;
  style?: CSSProperties;
}

/** A card that flips in 3D between back and face when `faceUp` changes. */
export function PlayingCard({ card, faceUp, emphasis = null, className, style }: PlayingCardProps): ReactElement {
  const up = faceUp && card !== null;
  return (
    <div
      className={`pc ${className ?? ''}`}
      data-face={up ? 'up' : 'down'}
      data-emphasis={emphasis ?? undefined}
      style={style}
      role="img"
      aria-label={up && card ? cardName(card) : t('蓋著的牌')}
    >
      <div className="pc-flip">
        <div className="pc-side pc-front">{card ? <CardFace card={card} /> : null}</div>
        <div className="pc-side pc-back">
          <CardBack />
        </div>
      </div>
    </div>
  );
}
