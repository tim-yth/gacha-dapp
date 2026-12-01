// Search query shared by the bottom search field (tab bar) and the Search page.
import { useSyncExternalStore } from 'react';

let query = '';
const listeners = new Set<() => void>();

export function setSearchQuery(q: string): void {
  if (q === query) return;
  query = q;
  for (const l of [...listeners]) l();
}

export function useSearchQuery(): string {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => query,
    () => '',
  );
}

/* Category the Games tab should show next (set by 「全部」 on home shelves). */
let category = 'all';
const catListeners = new Set<() => void>();

export function setGamesCategory(c: string): void {
  category = c;
  for (const l of [...catListeners]) l();
}

export function useGamesCategory(): [string, (c: string) => void] {
  const c = useSyncExternalStore(
    (l) => {
      catListeners.add(l);
      return () => catListeners.delete(l);
    },
    () => category,
    () => 'all',
  );
  return [c, setGamesCategory];
}
