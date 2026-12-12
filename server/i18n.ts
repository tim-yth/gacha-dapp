// Player-facing API text in the player's language (zh-Hant, zh-Hans or en).
//
// The text written in the code is Traditional Chinese and doubles as the dictionary key:
// server/i18n/zh-Hans.json and server/i18n/en.json map each source text (values written as
// {placeholders}) to its translation. A missing entry falls back to the source text.
//
// Not translated: the wallet sign-in (SIWE) message (EIP-4361, English ASCII), stored round
// summaries (play.summary), operator-only notes (withdrawal and anchor reasons) and logs.
import type { C } from './env';
import en from './i18n/en.json';
import zhHans from './i18n/zh-Hans.json';

export const LANGS = ['zh-Hant', 'zh-Hans', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'zh-Hant';

/** Values for the {placeholders} of a source text. */
export type Vars = Readonly<Record<string, string | number>>;

type Dict = Readonly<Record<string, string>>;

/** Translations by language; zh-Hant is the source language. */
export const DICTS: Readonly<Record<Exclude<Lang, 'zh-Hant'>, Dict>> = { 'zh-Hans': zhHans, en };

// ---------- which language ----------

/** BCP 47 tag → language: zh-TW / zh-HK / zh-MO / zh-Hant… → zh-Hant, other zh → zh-Hans, anything else → en. */
export function langForTag(tag: string): Lang | null {
  const parts = tag.trim().toLowerCase().replace(/_/g, '-').split('-');
  const primary = parts[0];
  if (!primary || primary === '*') return null;
  if (primary !== 'zh') return 'en';
  if (parts.includes('hant')) return 'zh-Hant';
  if (parts.includes('hans')) return 'zh-Hans';
  return parts.some((p) => p === 'tw' || p === 'hk' || p === 'mo') ? 'zh-Hant' : 'zh-Hans';
}

/** The most preferred language of an Accept-Language header (highest q, first on ties). */
function acceptedLang(header: string): Lang | null {
  let best: { lang: Lang; q: number } | null = null;
  for (const item of header.split(',')) {
    const [tag = '', ...params] = item.split(';');
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(p);
      if (m) q = Number(m[1]);
    }
    if (!(q > 0)) continue;
    const lang = langForTag(tag);
    if (lang && (!best || q > best.q)) best = { lang, q };
  }
  return best?.lang ?? null;
}

/** x-lang (sent by the web app on every request), else Accept-Language, else zh-Hant. */
export function langFrom(xLang: string | null | undefined, acceptLanguage: string | null | undefined): Lang {
  return (xLang ? langForTag(xLang) : null) ?? (acceptLanguage ? acceptedLang(acceptLanguage) : null) ?? DEFAULT_LANG;
}

/** The language of this request. */
export function requestLang(c: C): Lang {
  return langFrom(c.req.header('x-lang'), c.req.header('accept-language'));
}

// ---------- translating ----------

/** Puts vars into the {placeholders} of `text`; placeholders without a value stay as they are. */
export function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole));
}

function lookup(dict: Dict, key: string): string | undefined {
  return Object.hasOwn(dict, key) ? dict[key] : undefined;
}

interface Template {
  key: string;
  re: RegExp;
  names: string[];
}

let templates: Template[] | null = null;

/** Dictionary keys with {placeholders}, as patterns that match the text with the values filled in. */
function templateKeys(): Template[] {
  if (templates) return templates;
  const out: Template[] = [];
  for (const key of new Set([...Object.keys(DICTS.en), ...Object.keys(DICTS['zh-Hans'])])) {
    const names: string[] = [];
    const body = key
      .split(/\{(\w+)\}/)
      .map((part, i) => {
        if (i % 2 === 1) {
          names.push(part);
          return '(.+?)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('');
    if (names.length > 0) out.push({ key, re: new RegExp(`^${body}$`, 'su'), names });
  }
  templates = out;
  return out;
}

/**
 * `source` in `lang`. With vars, `source` is the template (「單局最高可下 {amount} USDT。」);
 * without, it can also be a text that already has its values in it (the shared game engines
 * throw those), which is matched against the dictionary's templates.
 */
export function t(lang: Lang, source: string, vars?: Vars): string {
  const dict = lang === 'zh-Hant' ? null : DICTS[lang];
  if (vars) return fill((dict && lookup(dict, source)) ?? source, vars);
  if (!dict) return source;
  const hit = lookup(dict, source);
  if (hit !== undefined) return hit;
  for (const tpl of templateKeys()) {
    const m = tpl.re.exec(source);
    if (!m) continue;
    const translated = lookup(dict, tpl.key);
    if (translated === undefined) return source;
    return fill(translated, Object.fromEntries(tpl.names.map((name, i) => [name, m[i + 1] ?? ''])));
  }
  return source;
}

/** Display name for a guest (「訪客 4821」, stored in Traditional Chinese) in `lang`; wallet names stay as they are. */
export function displayName(lang: Lang, name: string): string {
  return /^(訪客|玩家) \d+$/.test(name) ? t(lang, name) : name;
}
