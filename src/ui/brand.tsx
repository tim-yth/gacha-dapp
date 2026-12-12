// Voxa Bet logo pieces, drawn from the generated geometry in brand-paths.ts
// (source: docs/brand/voxa/_src, artwork and rules: docs/brand/voxa/final/README.md).
// Colours follow the light / dark theme through light-dark(), like the rest of the tokens.
import { useId } from 'react';
import type { CSSProperties } from 'react';
import { BRAND_PATHS } from './brand-paths';

/** Brand cyan (mark + BET) and the VOXA letters, for light / dark surfaces. */
export const BRAND_CYAN = 'light-dark(#0091C2, #20D6FF)';
export const BRAND_INK = 'light-dark(#0A1D29, #FFFFFF)';

const safeId = (id: string) => 'vb' + id.replace(/[^a-zA-Z0-9_-]/g, '');

interface Labelled {
  /** Accessible name; without it the graphic is hidden from assistive tech. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}
const a11y = (label?: string) => (label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const });

/** The slanted five-bar V on its own. `size` is the height; defaults to the brand cyan. */
export function BrandGlyph({ size = 24, color = BRAND_CYAN, label, className, style }: Labelled & { size?: number | string; color?: string }) {
  const { w, h, d } = BRAND_PATHS.glyph;
  const height = typeof size === 'number' ? size : undefined;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={height ? (height * w) / h : undefined}
      height={height}
      className={className}
      style={typeof size === 'string' ? { height: size, width: 'auto', aspectRatio: `${w} / ${h}`, ...style } : style}
      focusable="false"
      {...a11y(label)}
    >
      <path d={d} style={{ fill: color }} />
    </svg>
  );
}

/** App-icon tile: night background with the cyan bars (same art as /icons/icon.svg). */
export function BrandMark({ size = 28, radius, label, className, style }: Labelled & { size?: number; radius?: number }) {
  const id = safeId(useId());
  const r = radius ?? Math.round(size * 0.2237);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      style={{ borderRadius: r, flex: 'none', ...style }}
      focusable="false"
      {...a11y(label)}
    >
      <defs>
        <radialGradient id={`${id}bg`} cx="0.5" cy="0.38" r="0.75">
          <stop offset="0" stopColor="#0D2E3F" />
          <stop offset="1" stopColor="#050F16" />
        </radialGradient>
        <linearGradient id={`${id}bar`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8CF0FF" />
          <stop offset="1" stopColor="#20D6FF" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${id}bg)`} />
      <path d={BRAND_PATHS.tile.d} fill={`url(#${id}bar)`} />
    </svg>
  );
}

/**
 * Logo lockup: mark + VOXA + BET. `height` is the mark height (the letters are ~80% of it).
 * tone 'auto' follows the theme; 'white' for coloured surfaces and photos.
 * text: only VOXA BET, cropped to the letters (for stacked layouts under a BrandGlyph).
 */
export function BrandWordmark({
  height = 28,
  tone = 'auto',
  text = false,
  label,
  className,
  style,
}: Labelled & { height?: number; tone?: 'auto' | 'white'; text?: boolean }) {
  const wm = BRAND_PATHS.wordmark;
  const box = text ? wm.text : { x: 0, y: 0, w: wm.w, h: wm.h };
  const white = tone === 'white';
  return (
    <svg
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      width={(height * box.w) / box.h}
      height={height}
      className={className}
      style={{ flex: 'none', ...style }}
      focusable="false"
      {...a11y(label)}
    >
      {text ? null : <path d={wm.mark} style={{ fill: white ? '#FFFFFF' : BRAND_CYAN }} />}
      <path d={wm.voxa} style={{ fill: white ? '#FFFFFF' : BRAND_INK }} />
      <path d={wm.bet} style={{ fill: white ? '#FFFFFF' : BRAND_CYAN }} />
    </svg>
  );
}
