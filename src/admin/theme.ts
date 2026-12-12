// Dashboard appearance: dark (default), light, or following the device. Remembered in this browser
// apart from the game site's own setting; admin.html applies it before the first paint.
import { useSyncExternalStore } from 'react';

export type AdminTheme = 'auto' | 'light' | 'dark';

const KEY = 'starbox:admin-theme';
const listeners = new Set<() => void>();
const media = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;

function read(): AdminTheme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'auto' || v === 'light' || v === 'dark') return v;
  } catch {
    /* storage off */
  }
  return 'dark';
}

let current = read();

/** The scheme actually showing. */
export function resolvedTheme(t: AdminTheme = current): 'light' | 'dark' {
  return t === 'auto' ? (media?.matches === false ? 'light' : 'dark') : t;
}

function apply(): void {
  const html = document.documentElement;
  if (current === 'auto') delete html.dataset.theme;
  else html.dataset.theme = current;
  const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (scheme) scheme.content = current === 'auto' ? 'light dark' : current;
  const color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (color) color.content = resolvedTheme() === 'light' ? '#f2f2f7' : '#000000';
}

export function setTheme(t: AdminTheme): void {
  current = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* storage off: still applies for this visit */
  }
  apply();
  listeners.forEach((fn) => fn());
}

media?.addEventListener('change', () => {
  if (current !== 'auto') return;
  apply();
  listeners.forEach((fn) => fn());
});

export function useTheme(): AdminTheme {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
  );
}

apply();
