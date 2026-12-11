// Small data layer for pages: stale-while-revalidate fetching with a shared
// in-memory cache, refreshed when something changes (round finished, card
// sold, account switched) or when the app returns to the foreground.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiFailure } from '../api/client';
import { useAccount } from '../api/account';
import { t } from './i18n';

let version = 0;
const listeners = new Set<() => void>();

/** Mark server data as changed; mounted resources refetch. */
export function bumpData(): void {
  version++;
  for (const l of [...listeners]) l();
}

function useDataVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
}

const cache = new Map<string, unknown>();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') bumpData();
  });
}

export interface Resource<T> {
  data: T | undefined;
  /** zh-TW message when the first load failed (null while data exists). */
  error: string | null;
  loading: boolean;
  reload: () => void;
  /** Replace the cached value (optimistic updates). */
  mutate: (fn: (d: T | undefined) => T | undefined) => void;
}

/** Fetch `key` (null = skip). Re-runs on bumpData(), account change, and reload(). */
export function useResource<T>(key: string | null, fetcher: (signal: AbortSignal) => Promise<T>): Resource<T> {
  const { account, status } = useAccount();
  const ver = useDataVersion();
  const fullKey = key && account ? `${account.id}|${key}` : null;
  const [data, setData] = useState<T | undefined>(() => (fullKey ? (cache.get(fullKey) as T | undefined) : undefined));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    if (!fullKey) {
      setData(undefined);
      return;
    }
    const cached = cache.get(fullKey) as T | undefined;
    if (cached !== undefined) setData(cached);
    const ctl = new AbortController();
    setLoading(true);
    fetcherRef
      .current(ctl.signal)
      .then((d) => {
        cache.set(fullKey, d);
        setData(d);
        setError(null);
      })
      .catch((e) => {
        if ((e as Error)?.name === 'AbortError') return;
        setError(e instanceof ApiFailure ? e.message : t('暫時連不上，請稍後再試。'));
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [fullKey, ver, tick]);

  const reload = useCallback(() => setTick((x) => x + 1), []);
  const mutate = useCallback(
    (fn: (d: T | undefined) => T | undefined) => {
      setData((d) => {
        const next = fn(d);
        if (fullKey) cache.set(fullKey, next);
        return next;
      });
    },
    [fullKey],
  );

  return {
    data,
    error: data === undefined ? (error ?? (status === 'error' ? t('暫時連不上，請稍後再試。') : null)) : null,
    loading: loading || (status === 'loading' && data === undefined),
    reload,
    mutate,
  };
}

/** Re-render every `ms` (countdowns). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}
