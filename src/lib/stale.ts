// A new version went live while this page was open: the old page's code chunks are gone from the
// server, so opening a game or page that wasn't loaded yet fails. Reload once to get the new
// version (at most once per 30 seconds, so a real outage never loops); anything still failing
// shows the screen's error view (RouteBoundary in src/app/routes.tsx) instead of a blank page.
import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

const KEY = 'starbox:stale-reload';
const MIN_GAP_MS = 30_000;

/** Reload the page unless that was just tried. True when a reload is under way. */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < MIN_GAP_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/** React.lazy that reloads into the new version when the chunk is gone. */
export function lazyChunk<T extends ComponentType<any>>(load: () => Promise<{ default: T }>): LazyExoticComponent<T> {
  return lazy(() =>
    load().catch((e: unknown) => {
      // Stay pending while the page reloads; otherwise let the error view take over.
      if (reloadForNewVersion()) return new Promise<{ default: T }>(() => {});
      throw e;
    }),
  );
}

/** Vite reports a failed chunk preload (same cause) on window. */
export function installStaleReload(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewVersion()) event.preventDefault();
  });
}
