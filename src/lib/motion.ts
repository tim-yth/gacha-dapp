// Motion helpers: SwiftUI-equivalent springs for motion/react, and the
// combined "full motion allowed" switch (system + in-app reduce motion).
import { useSyncExternalStore } from 'react';
import { getSettings, useSettings } from './settings';

/** spring(duration:bounce:) equivalents. visualDuration ≈ SwiftUI duration. */
export const spring = {
  /** Navigation, sheets, default UI. */
  smooth: { type: 'spring', visualDuration: 0.45, bounce: 0 },
  /** Buttons, toggles, selection. */
  snappy: { type: 'spring', visualDuration: 0.36, bounce: 0.15 },
  /** Celebrations only. */
  bouncy: { type: 'spring', visualDuration: 0.5, bounce: 0.3 },
  /** Small state changes. */
  quick: { type: 'spring', visualDuration: 0.28, bounce: 0.08 },
} as const;

/** Plain fade used instead of movement when motion is reduced. */
export const fade = { type: 'tween', duration: 0.2, ease: 'easeOut' } as const;

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribeSystem(fn: () => void): () => void {
  if (typeof matchMedia === 'undefined') return () => {};
  const mq = matchMedia(QUERY);
  mq.addEventListener('change', fn);
  return () => mq.removeEventListener('change', fn);
}

function systemReduced(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia(QUERY).matches;
}

export function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(subscribeSystem, systemReduced, () => false);
}

/** false when the system or the in-app setting asks for reduced motion. */
export function useFullMotion(): boolean {
  const s = useSettings();
  const sys = useSystemReducedMotion();
  return !(sys || s.reduceMotion);
}

/** Non-hook variant for event handlers and imperative animations. */
export function fullMotionNow(): boolean {
  return !(systemReduced() || getSettings().reduceMotion);
}

/** Rubber-band resistance like UIScrollView (c ≈ 0.55). */
export function rubberband(offset: number, dimension: number, c = 0.55): number {
  const sign = Math.sign(offset);
  const x = Math.abs(offset);
  return sign * (1 - 1 / ((x * c) / dimension + 1)) * dimension;
}

/** Project where a flick would come to rest (UIScrollView deceleration ≈ 0.998/ms). */
export function project(velocityPxPerS: number, decel = 0.998): number {
  const v = velocityPxPerS / 1000;
  return (v * decel) / (1 - decel);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
