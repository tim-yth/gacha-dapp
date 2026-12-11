// Translations. The source strings are the Traditional Chinese texts in the code:
// t('餘額不足') returns them as they are for zh-Hant, and looks them up in
// src/i18n/<locale>/*.json (one file per area, merged) for the other languages.
// Placeholders: t('這次下注 {amount} · 去儲值', { amount: fmtMoney(x) }). A missing
// translation falls back to the Traditional Chinese text.
import { useSyncExternalStore } from 'react';

export type Locale = 'zh-Hant' | 'zh-Hans' | 'en';

export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'zh-Hant', label: '繁體中文' },
  { id: 'zh-Hans', label: '简体中文' },
  { id: 'en', label: 'English' },
];

const KEY = 'starbox:locale';
const loaders = import.meta.glob<Record<string, string>>('../i18n/*/*.json', { import: 'default' });
const listeners = new Set<() => void>();

let locale: Locale = detect();
let dict: Record<string, string> = {};

/** Saved choice, else the device language: Traditional for TW/HK/MO, Simplified for other Chinese, otherwise English. */
function detect(): Locale {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'zh-Hant' || saved === 'zh-Hans' || saved === 'en') return saved;
  } catch {
    /* storage disabled */
  }
  const langs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const raw of langs) {
    const l = (raw ?? '').toLowerCase();
    if (!l) continue;
    if (l.startsWith('zh')) return /hant|tw|hk|mo/.test(l) ? 'zh-Hant' : 'zh-Hans';
    return 'en';
  }
  return 'zh-Hant';
}

const HTML_LANG: Record<Locale, string> = { 'zh-Hant': 'zh-TW', 'zh-Hans': 'zh-CN', en: 'en' };

async function load(l: Locale): Promise<void> {
  let next: Record<string, string> = {};
  if (l !== 'zh-Hant') {
    const files = Object.entries(loaders).filter(([path]) => path.includes(`/${l}/`));
    const parts = await Promise.all(files.map(([, get]) => get()));
    next = Object.assign({}, ...parts);
  }
  dict = next;
  locale = l;
  if (typeof document !== 'undefined') document.documentElement.lang = HTML_LANG[l];
  listeners.forEach((fn) => fn());
}

/** Resolves once the starting language is loaded (render after it, so there is no flash of Chinese). */
export const localeReady: Promise<void> = load(locale).catch(() => undefined);

export function getLocale(): Locale {
  return locale;
}

/** Switch language and remember it. */
export async function setLocale(l: Locale): Promise<void> {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* keep it for this visit */
  }
  await load(l);
}

/** Translate a Traditional Chinese source string. */
export function t(source: string, vars?: Record<string, string | number>): string {
  let s = locale === 'zh-Hant' ? source : (dict[source] ?? source);
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return s;
}

/** Current language; components using it re-render when it changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => locale,
    () => locale,
  );
}

/**
 * t() for a sentence with a count in it. English uses the "<source>|one" entry when
 * the count is 1 (e.g. '{count} 張' → '{count} cards', '{count} 張|one' → '{count} card');
 * Chinese has no plural, so it is just t(source, vars).
 */
export function tn(source: string, count: number, vars?: Record<string, string | number>): string {
  if (count === 1 && locale === 'en') {
    const one = `${source}|one`;
    if (one in dict) return t(one, vars);
  }
  return t(source, vars);
}

/**
 * t() for a short word whose meaning depends on where it is shown (關閉 on a close
 * button vs. a switch that is off). Other languages look up "<source>|<context>"
 * first, then the plain source.
 */
export function tc(source: string, context: string, vars?: Record<string, string | number>): string {
  if (locale !== 'zh-Hant') {
    const key = `${source}|${context}`;
    if (key in dict) return t(key, vars);
  }
  return t(source, vars);
}
