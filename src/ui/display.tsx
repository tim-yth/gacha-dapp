import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Icon } from './icons';
import type { IconName } from './icons';
import { useFullMotion } from '../lib/motion';
import type { Rarity } from '../../shared/cards';
import { RARITY_LABEL } from '../../shared/cards';
import './display.css';
import { t } from '../lib/i18n';

const SQUIRCLE =
  'M64.208 0c12.528 0 18.793 0 23.578 2.438a22.37 22.37 0 0 1 9.776 9.776c2.438 4.785 2.438 11.049 2.438 23.578L100 64.208c0 12.528 0 18.793 -2.438 23.578a22.37 22.37 0 0 1 -9.776 9.776c-4.785 2.438 -11.049 2.438 -23.578 2.438L35.792 100c-12.528 0 -18.793 0 -23.578 -2.438a22.37 22.37 0 0 1 -9.776 -9.776c-2.438 -4.785 -2.438 -11.049 -2.438 -23.578L0 35.792c0 -12.528 0 -18.793 2.438 -23.578a22.37 22.37 0 0 1 9.776 -9.776c4.785 -2.438 11.049 -2.438 23.578 -2.438Z';

/* ------------------------------------------------------------------ */
/* App icon                                                            */
/* ------------------------------------------------------------------ */

export interface AppIconProps {
  src: string;
  /** Larger source for big tiles (srcset 2x). */
  srcLarge?: string;
  alt?: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** Shared-element id for zoom transitions (motion layoutId). */
  layoutId?: string;
}

/** Cover art as an App Store icon: continuous corners (22.37%) and a 0.5px inner stroke. */
export function AppIcon({ src, srcLarge, alt = '', size = 64, className, style, layoutId }: AppIconProps) {
  const img = (
    <img
      src={src}
      srcSet={srcLarge ? `${src} 1x, ${srcLarge} 2x` : undefined}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
  const rim = (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d={SQUIRCLE} fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  );
  if (layoutId) {
    return (
      <motion.span layoutId={layoutId} className={`app-icon ${className ?? ''}`} style={{ width: size, height: size, ...style }}>
        {img}
        {rim}
      </motion.span>
    );
  }
  return (
    <span className={`app-icon ${className ?? ''}`} style={{ width: size, height: size, ...style }}>
      {img}
      {rim}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

export interface BadgeProps {
  children: ReactNode;
  /** Any CSS colour; defaults to secondary label. */
  color?: string;
  variant?: 'tinted' | 'filled';
  size?: 'regular' | 'small';
  dot?: boolean;
  className?: string;
}

export function Badge({ children, color, variant = 'tinted', size = 'regular', dot, className }: BadgeProps) {
  return (
    <span className={`badge ${className ?? ''}`} data-variant={variant} data-size={size} style={color ? ({ '--badge-c': color } as CSSProperties) : undefined}>
      {dot ? <span className="badge-dot" /> : null}
      {children}
    </span>
  );
}

export const RARITY_COLOR: Record<Rarity, string> = {
  N: 'var(--rarity-n)',
  R: 'var(--rarity-r)',
  SR: 'var(--rarity-sr)',
  SSR: 'var(--rarity-ssr)',
  UR: 'var(--rarity-ur)',
};

/** Rarity pill: 「SR 超稀有」; UR uses the rainbow gradient. */
export function RarityBadge({ rarity, size = 'regular', withLabel = true }: { rarity: Rarity; size?: 'regular' | 'small'; withLabel?: boolean }) {
  return (
    <span
      className="badge"
      data-variant={rarity === 'UR' ? 'ur' : 'tinted'}
      data-size={size}
      style={{ '--badge-c': RARITY_COLOR[rarity] } as CSSProperties}
    >
      {rarity}
      {withLabel ? <span style={{ fontWeight: 500 }}>{t(RARITY_LABEL[rarity])}</span> : null}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Number ticker: changed characters roll like SwiftUI numericText     */
/* ------------------------------------------------------------------ */

export interface NumberTickerProps {
  value: number;
  format?: (n: number) => string;
  className?: string;
  style?: CSSProperties;
}

export function NumberTicker({ value, format = (n) => n.toFixed(2), className, style }: NumberTickerProps) {
  const text = format(value);
  const prev = useRef(value);
  const [dir, setDir] = useState(1);
  const full = useFullMotion();
  const first = useRef(true);
  useEffect(() => {
    if (value !== prev.current) setDir(value > prev.current ? 1 : -1);
    prev.current = value;
    first.current = false;
  }, [value]);
  const chars = text.split('');
  const n = chars.length;
  const tr = full ? { type: 'spring' as const, visualDuration: 0.42, bounce: 0.12 } : { duration: 0.15 };
  return (
    <span className={`ticker ${className ?? ''}`} style={style} aria-label={text} role="text">
      {chars.map((ch, i) => (
        <span key={n - i} className="ticker-slot" aria-hidden="true">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={ch}
              className="ticker-ch"
              initial={full ? { y: dir > 0 ? '55%' : '-55%', opacity: 0, filter: 'blur(2px)' } : { opacity: 0 }}
              animate={{ y: '0%', opacity: 1, filter: 'blur(0px)' }}
              exit={full ? { y: dir > 0 ? '-55%' : '55%', opacity: 0, filter: 'blur(2px)' } : { opacity: 0 }}
              transition={tr}
            >
              {ch}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Empty state / skeleton                                               */
/* ------------------------------------------------------------------ */

export interface EmptyStateProps {
  icon?: IconName;
  title: ReactNode;
  message?: ReactNode;
  action?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function EmptyState({ icon, title, message, action, className, style }: EmptyStateProps) {
  return (
    <div className={`empty ${className ?? ''}`} style={style}>
      {icon ? <Icon name={icon} size={52} weight={1.5} className="empty-icon" /> : null}
      <div className="empty-title">{title}</div>
      {message ? <p className="empty-message">{message}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ width = '100%', height = 16, radius, className, style }: { width?: number | string; height?: number | string; radius?: number | string; className?: string; style?: CSSProperties }) {
  return <span className={`skeleton ${className ?? ''}`} aria-hidden="true" style={{ width, height, borderRadius: radius, ...style }} />;
}

/** A few lines of redacted text. */
export function SkeletonText({ lines = 2, className }: { lines?: number; className?: string }) {
  return (
    <span className={className} style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} height={12} width={i === lines - 1 && lines > 1 ? '60%' : '100%'} radius={6} />
      ))}
    </span>
  );
}
