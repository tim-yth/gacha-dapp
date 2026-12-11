// Second half of ./pin-locale: src/lib/i18n has read the language by now.
import { localeReady } from '../lib/i18n';
import { savedLocale } from './pin-locale';

try {
  if (savedLocale === null) localStorage.removeItem('starbox:locale');
  else localStorage.setItem('starbox:locale', savedLocale);
} catch {
  /* nothing to restore */
}

export { localeReady };
