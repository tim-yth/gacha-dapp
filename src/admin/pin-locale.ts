// The dashboard is Traditional Chinese only, but the shared UI kit (src/ui) translates its
// few built-in words (取消, 完成…) by the game site's saved language. That language is read
// once, when src/lib/i18n is first evaluated: this module runs just before it (first import
// in main.tsx) and makes it see Traditional Chinese; ./unpin-locale puts the player's choice back.
const KEY = 'starbox:locale';

export let savedLocale: string | null = null;

try {
  savedLocale = localStorage.getItem(KEY);
  localStorage.setItem(KEY, 'zh-Hant');
} catch {
  /* storage disabled: i18n falls back to the device language */
}
