import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, CSSProperties, ElementType, HTMLAttributes, ReactNode } from 'react';
import { Icon } from './icons';
import type { IconName } from './icons';
import { haptic } from '../lib/haptics';
import type { HapticKind } from '../lib/haptics';
import './button.css';
import { t } from '../lib/i18n';

export type ButtonTone = 'primary' | 'secondary' | 'success' | 'destructive' | 'gray' | 'plain' | 'plain-destructive';
export type ButtonSize = 'large' | 'regular' | 'small';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  tone?: ButtonTone;
  size?: ButtonSize;
  /** Stretch to the container width. */
  full?: boolean;
  /** Show a spinner and ignore taps. */
  loading?: boolean;
  icon?: IconName;
  /** Optional second line under the label (e.g. '下注 10.00 USDT'). */
  detail?: ReactNode;
  /** Haptic on tap; false to disable. Default 'light'. */
  feedback?: HapticKind | false;
  children?: ReactNode;
}

const GLASS: Record<ButtonTone, string> = {
  primary: 'glass glass-tint',
  secondary: 'glass',
  success: 'glass',
  destructive: 'glass',
  gray: '',
  plain: '',
  'plain-destructive': '',
};

/** Capsule Liquid Glass button. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { tone = 'primary', size = 'regular', full, loading, icon, detail, feedback = 'light', className, children, onClick, disabled, type = 'button', ...rest },
  ref,
) {
  const iconSize = size === 'small' ? 16 : 20;
  return (
    <button
      ref={ref}
      type={type}
      className={`btn ${GLASS[tone]} ${className ?? ''}`}
      data-tone={tone}
      data-size={size}
      data-full={full ? '' : undefined}
      data-busy={loading ? '' : undefined}
      data-press={tone === 'plain' || tone === 'plain-destructive' ? 'dim' : 'glass'}
      disabled={disabled}
      aria-busy={loading || undefined}
      onClick={(e) => {
        if (loading) return;
        if (feedback) haptic(feedback);
        onClick?.(e);
      }}
      {...rest}
    >
      <span className="btn-label">
        {icon ? <Icon name={icon} size={iconSize} weight={2} /> : null}
        {detail != null ? (
          <span className="btn-two">
            <span>{children}</span>
            <span className="btn-detail">{detail}</span>
          </span>
        ) : (
          <span>{children}</span>
        )}
      </span>
      {loading ? (
        <span className="btn-spinner">
          <ActivityIndicator size={size === 'small' ? 16 : 20} color="currentColor" />
        </span>
      ) : null}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** Accessible name (required: icon-only). */
  label: string;
  tone?: 'glass' | 'primary' | 'plain';
  size?: ButtonSize;
  filled?: boolean;
  feedback?: HapticKind | false;
}

/** 44px glass circle with a glyph (back, info, close, …). */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, tone = 'glass', size = 'regular', filled, feedback = 'light', className, onClick, type = 'button', ...rest },
  ref,
) {
  const glyph = size === 'small' ? 16 : size === 'large' ? 24 : 20;
  const cls = tone === 'glass' ? 'glass' : tone === 'primary' ? 'glass glass-tint' : '';
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={`icon-btn ${cls} ${className ?? ''}`}
      data-tone={tone}
      data-size={size}
      data-press="glass"
      onClick={(e) => {
        if (feedback) haptic(feedback);
        onClick?.(e);
      }}
      {...rest}
    >
      <Icon name={icon} size={glyph} weight={2} filled={filled} />
    </button>
  );
});

export interface GlassSurfaceProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  /** Corner radius (CSS length). Default var(--r-xl). */
  radius?: string | number;
  /** Denser fill for text-heavy surfaces. */
  strong?: boolean;
  /** No drop shadow (glass resting on glass). */
  flat?: boolean;
  /** Tinted with the accent colour. */
  tint?: boolean;
}

/** A Liquid Glass panel. Use only for the functional layer (bars, controls, sheets). */
export function GlassSurface({ as: Tag = 'div', radius = 'var(--r-xl)', strong, flat, tint, className, style, ...rest }: GlassSurfaceProps) {
  const cls = ['glass', strong ? 'glass-strong' : '', flat ? 'glass-flat' : '', tint ? 'glass-tint' : '', className ?? ''].join(' ');
  return <Tag className={cls} style={{ borderRadius: radius, ...style } as CSSProperties} {...rest} />;
}

/** iOS activity indicator: 8 spokes, stepping rotation. */
export function ActivityIndicator({ size = 20, color, label = t('載入中'), className }: { size?: number; color?: string; label?: string; className?: string }) {
  const spokes = Array.from({ length: 8 }, (_, i) => i);
  return (
    <svg
      className={`spinner ${className ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="progressbar"
      aria-label={label}
      style={color ? { color } : undefined}
    >
      {spokes.map((i) => (
        <rect
          key={i}
          x="10.9"
          y="1.6"
          width="2.2"
          height="6.2"
          rx="1.1"
          fill="currentColor"
          opacity={0.18 + (0.82 * (i + 1)) / 8}
          transform={`rotate(${i * 45} 12 12)`}
        />
      ))}
    </svg>
  );
}
