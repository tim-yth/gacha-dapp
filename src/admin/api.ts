// Dashboard ↔ /api/admin/*: the admin key (this tab, or remembered on this device),
// requests, and a polling hook that refreshes every 30 seconds while the page is visible.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

const KEY = 'starbox:admin-key';
export const REFRESH_MS = 30_000;

// ---------- key ----------

const listeners = new Set<() => void>();
let key: string | null = readKey();

function readKey(): string | null {
  try {
    return sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function emit() {
  listeners.forEach((fn) => fn());
}

export function saveKey(value: string, remember: boolean): void {
  key = value;
  try {
    sessionStorage.setItem(KEY, value);
    if (remember) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    /* keep it in memory for this visit */
  }
  emit();
}

/** Why the dashboard went back to the sign-in screen (shown there once). */
export let signOutReason: string | null = null;

export function signOut(reason: string | null = null): void {
  key = null;
  signOutReason = reason;
  try {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  emit();
}

export function useAdminKey(): string | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => key,
  );
}

// ---------- requests ----------

export class AdminError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const WRONG_KEY = '管理金鑰不對，請重新輸入。';
const LOCKED = '管理金鑰輸錯太多次，請 10 分鐘後再試。';

/** Plain-language message for a failed request. */
export function errorText(e: unknown): string {
  if (e instanceof AdminError) return e.message;
  return '連不上伺服器，請確認網路後再試。';
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, withKey = key): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        'x-admin-key': withKey ?? '',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new AdminError(0, 'NETWORK', '連不上伺服器，請確認網路後再試。');
  }
  let data: { ok?: boolean; error?: { code?: string; message?: string } } | null = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON (e.g. a proxy error page) */
  }
  if (res.ok && data?.ok !== false) return data as T;
  const code = data?.error?.code ?? 'INTERNAL';
  if (res.status === 403 && code === 'FORBIDDEN' && path.startsWith('/admin/') && !path.startsWith('/admin/money') && !path.includes('/withdrawals/')) {
    throw new AdminError(403, code, WRONG_KEY);
  }
  if (res.status === 429 && path.startsWith('/admin/')) throw new AdminError(429, code, LOCKED);
  throw new AdminError(res.status, code, data?.error?.message ?? '伺服器出了點問題，請稍後再試。');
}

export const adminGet = <T>(path: string) => call<T>('GET', path);
export const adminPost = <T>(path: string, body: unknown = {}) => call<T>('POST', path, body);

/** Checks a key before it is saved: null = it works, otherwise what went wrong. */
export async function tryKey(candidate: string): Promise<string | null> {
  try {
    await call('GET', '/admin/overview?range=24h', undefined, candidate);
    return null;
  } catch (e) {
    return errorText(e);
  }
}

// ---------- polling ----------

export interface Polled<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  updatedAt: number | null;
  refresh: () => void;
}

/**
 * GET `path` now, whenever it changes, every 30 s while the tab is visible, and on refresh().
 * A wrong key signs the dashboard out; other errors keep the last data on screen.
 */
export function usePolled<T>(path: string | null, intervalMs = REFRESH_MS): Polled<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean; updatedAt: number | null; path: string | null }>({
    data: null,
    error: null,
    loading: path !== null,
    updatedAt: null,
    path,
  });
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (path === null) return;
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true, ...(s.path !== path ? { data: null, error: null, path } : {}) }));
    try {
      const data = await adminGet<T>(path);
      if (mine === seq.current) setState({ data, error: null, loading: false, updatedAt: Date.now(), path });
    } catch (e) {
      if (e instanceof AdminError && (e.status === 403 || e.status === 429) && e.code !== 'BAD_INPUT') {
        signOut(errorText(e));
        return;
      }
      if (mine === seq.current) setState((s) => ({ ...s, error: errorText(e), loading: false }));
    }
  }, [path]);

  useEffect(() => {
    void load();
    if (path === null) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, path, intervalMs]);

  return { data: state.path === path ? state.data : null, error: state.error, loading: state.loading, updatedAt: state.updatedAt, refresh: load };
}
