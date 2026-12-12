// Layout breakpoints shared by the shell, sheets and pages (see docs/rebuild/DESKTOP.md).
// Phones (< 768px) keep the iPhone layout; from 768px the app gets a sidebar and
// sheets open as centred dialogs. Keep these in sync with the media queries in CSS.
import { useSyncExternalStore } from 'react';

/** Sidebar shell, centred dialogs instead of bottom sheets. */
export const DESKTOP_QUERY = '(min-width: 768px)';

function mq(): MediaQueryList | null {
  return typeof matchMedia === 'undefined' ? null : matchMedia(DESKTOP_QUERY);
}

/** True when the desktop/tablet layout is showing (read once, e.g. when a sheet opens). */
export function isDesktop(): boolean {
  return mq()?.matches ?? false;
}

function subscribe(l: () => void): () => void {
  const m = mq();
  if (!m) return () => {};
  m.addEventListener('change', l);
  return () => m.removeEventListener('change', l);
}

/** Re-renders when the window crosses the desktop breakpoint. */
export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, isDesktop, () => false);
}
