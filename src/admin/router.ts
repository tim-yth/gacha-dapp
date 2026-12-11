// Tiny router for /admin/* (history API; the server sends admin.html for every /admin path).
import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

if (typeof window !== 'undefined') window.addEventListener('popstate', emit);

export function navigate(path: string, replace = false): void {
  if (path === location.pathname + location.search) return;
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  emit();
}

export function usePath(): string {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => location.pathname,
  );
}

/** Query value of the current URL (re-read when the path changes). */
export function queryParam(name: string): string | null {
  return new URLSearchParams(location.search).get(name);
}
