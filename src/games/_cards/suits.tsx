// Suit pips drawn on a 100 × 100 box. Refined shapes, no font glyphs.
import type { ReactElement } from 'react';

/** 0 spade, 1 heart, 2 diamond, 3 club. */
export type Suit = 0 | 1 | 2 | 3;

export const SUIT_NAME = ['黑桃', '紅心', '方塊', '梅花'] as const;

export function isRed(suit: number): boolean {
  return suit === 1 || suit === 2;
}

const HEART = 'M50 89C46.5 85.6 9 61.5 9 35.5 9 21.6 19.3 11 32 11c8.6 0 14.6 4.7 18 11.6C53.4 15.7 59.4 11 68 11c12.7 0 23 10.6 23 24.5C91 61.5 53.5 85.6 50 89Z';
const DIAMOND = 'M50 5C58.6 21.8 70.4 37 87 50 70.4 63 58.6 78.2 50 95 41.4 78.2 29.6 63 13 50 29.6 37 41.4 21.8 50 5Z';
const SPADE =
  'M50 7c3.4 9.4 40 31.6 40 55.3C90 75.1 80.8 84 69.4 84c-7.4 0-13.2-3.7-16.6-9.2 1 8.4 4.2 14.4 10.2 20.2H37c6-5.8 9.2-11.8 10.2-20.2C43.8 80.3 38 84 30.6 84 19.2 84 10 75.1 10 62.3 10 38.6 46.6 16.4 50 7Z';
const CLUB_STEM = 'M47.6 62c-1 12.2-4.4 22.2-10.6 33h26c-6.2-10.8-9.6-20.8-10.6-33Z';

/** Pip as SVG children of a 100 × 100 box (use inside <svg> or <g transform>). */
export function SuitShape({ suit, fill }: { suit: number; fill: string }): ReactElement {
  switch (suit) {
    case 1:
      return <path d={HEART} fill={fill} />;
    case 2:
      return <path d={DIAMOND} fill={fill} />;
    case 3:
      return (
        <g fill={fill}>
          <circle cx="50" cy="28" r="18.5" />
          <circle cx="27.5" cy="56" r="18.5" />
          <circle cx="72.5" cy="56" r="18.5" />
          <path d="M40 40h20l6 20H34Z" />
          <path d={CLUB_STEM} />
        </g>
      );
    default:
      return <path d={SPADE} fill={fill} />;
  }
}

/** Standalone suit icon (inherits currentColor). */
export function SuitIcon({ suit, size = 16, className }: { suit: number; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false" className={className}>
      <SuitShape suit={suit} fill="currentColor" />
    </svg>
  );
}
