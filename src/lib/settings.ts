// App preferences (appearance, glass, sound, haptics, motion, card reveal).
// Persisted in localStorage, applied to <html> data attributes, readable
// outside React (getSettings) and inside (useSettings / useSetting).
import { useSyncExternalStore } from 'react';
import { setMuted } from './sound';

export type ThemePref = 'auto' | 'light' | 'dark';
export type GlassPref = 'clear' | 'default' | 'tinted';

export interface Settings {
  theme: ThemePref;
  glass: GlassPref;
  sound: boolean;
  haptics: boolean;
  /** In-app "reduce motion" (the system setting is honoured as well). */
  reduceMotion: boolean;
  /** Skip the pack-opening animation and show a compact result only. */
  quickReveal: boolean;
  /** Sell every new card back right after the round. */
  autoSell: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  glass: 'default',
  sound: true,
  haptics: true,
  reduceMotion: false,
  quickReveal: true,
  autoSell: true,
};

/** Settings saved before 2026-12-11 (no `v`) move once to the new defaults: dark unless light was
 *  chosen, quick reveal and auto sell-back on. Choices made after that are kept. */
const SETTINGS_VERSION = 2;

const KEY = 'starbox:settings:v1';
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const s = { ...DEFAULT_SETTINGS };
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      if (parsed[k] !== undefined && typeof parsed[k] === typeof DEFAULT_SETTINGS[k]) {
        (s as Record<string, unknown>)[k] = parsed[k];
      }
    }
    if (!['auto', 'light', 'dark'].includes(s.theme)) s.theme = DEFAULT_SETTINGS.theme;
    if (!['clear', 'default', 'tinted'].includes(s.glass)) s.glass = 'default';
    if ((parsed as { v?: number }).v !== SETTINGS_VERSION) {
      if (s.theme === 'auto') s.theme = 'dark';
      s.quickReveal = true;
      s.autoSell = true;
      localStorage.setItem(KEY, JSON.stringify({ ...s, v: SETTINGS_VERSION }));
    }
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let state: Settings = load();

const THEME_COLOR = { light: '#f2f2f7', dark: '#000000' };

/** Push settings onto <html> and side systems (sound). Safe to call repeatedly. */
export function applySettings(s: Settings = state): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  if (s.theme === 'auto') delete html.dataset.theme;
  else html.dataset.theme = s.theme;
  if (s.glass === 'default') delete html.dataset.glass;
  else html.dataset.glass = s.glass;
  if (s.reduceMotion) html.dataset.motion = 'reduced';
  else delete html.dataset.motion;
  setMuted(!s.sound);
  // Keep the browser chrome (Safari's status bar and toolbar) in step with a forced theme: they
  // follow the page's colour scheme and background, not the app's data-theme.
  const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (scheme) scheme.content = s.theme === 'auto' ? 'light dark' : s.theme;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((m) => {
    const media = m.getAttribute('media') ?? '';
    const natural = media.includes('dark') ? THEME_COLOR.dark : THEME_COLOR.light;
    m.content = s.theme === 'auto' ? natural : THEME_COLOR[s.theme];
  });
}

function emit() {
  for (const l of listeners) l();
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, v: SETTINGS_VERSION }));
  } catch {
    /* storage full or disabled: keep in memory */
  }
}

export function getSettings(): Settings {
  return state;
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  if (state[key] === value) return;
  state = { ...state, [key]: value };
  persist();
  applySettings(state);
  emit();
}

export function subscribeSettings(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

if (typeof window !== 'undefined') {
  // Another tab changed preferences.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    state = load();
    applySettings(state);
    emit();
  });
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}

export function useSetting<K extends keyof Settings>(key: K): [Settings[K], (v: Settings[K]) => void] {
  const s = useSettings();
  return [s[key], (v: Settings[K]) => setSetting(key, v)];
}

/** Effective colour scheme right now (resolves 'auto' against the system). */
export function resolvedScheme(): 'light' | 'dark' {
  if (state.theme !== 'auto') return state.theme;
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
