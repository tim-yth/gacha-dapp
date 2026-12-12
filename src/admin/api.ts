// Dashboard ↔ /api/admin/*: every request carries the operator's Google sign-in
// (Authorization: Bearer <ID token>), plus a polling hook that refreshes every 30 seconds
// while the page is visible. Signing in and out lives in session.ts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { devKey, idToken } from './firebase';

export const REFRESH_MS = 30_000;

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

/** The server's answers when the sign-in itself is refused (asked for in Traditional Chinese). */
export const NOT_AN_ADMIN = '這個 Google 帳號沒有管理權限。';
const NO_PERMISSION = '沒有權限。';
const OFFLINE = '連不上伺服器，請確認網路後再試。';
export const TOO_MANY = '登入失敗太多次，請 10 分鐘後再試。';

/** True when the request was refused because of who is signed in (not because of what was asked). */
export function isAccessError(e: unknown): e is AdminError {
  if (!(e instanceof AdminError)) return false;
  if (e.status === 401 || e.status === 429) return true;
  return e.status === 403 && (e.code === 'SIGNED_OUT' || e.message === NOT_AN_ADMIN || e.message === NO_PERMISSION);
}

/** Plain-language message for a failed request. */
export function errorText(e: unknown): string {
  if (e instanceof AdminError) return e.message;
  return OFFLINE;
}

/** Called when a request is refused because of the sign-in (session.ts signs the dashboard out). */
let accessDenied: (e: AdminError) => void = () => undefined;
export function onAccessDenied(fn: (e: AdminError) => void): void {
  accessDenied = fn;
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const dev = devKey();
  let token: string | null;
  try {
    token = dev ? 'dev' : await idToken();
  } catch {
    throw new AdminError(0, 'NETWORK', OFFLINE);
  }
  if (!token) {
    const e = new AdminError(403, 'SIGNED_OUT', '請重新登入。');
    accessDenied(e);
    throw e;
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(dev ? { 'x-admin-key': dev } : { authorization: `Bearer ${token}` }),
        'x-lang': 'zh-Hant',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new AdminError(0, 'NETWORK', OFFLINE);
  }
  let data: { ok?: boolean; error?: { code?: string; message?: string } } | null = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON (e.g. a proxy error page) */
  }
  if (res.ok && data?.ok !== false) return data as T;
  const code = data?.error?.code ?? 'INTERNAL';
  const message = res.status === 429 && path.startsWith('/admin/') ? TOO_MANY : (data?.error?.message ?? '伺服器出了點問題，請稍後再試。');
  const e = new AdminError(res.status, code, message);
  if (path.startsWith('/admin/') && isAccessError(e)) accessDenied(e);
  throw e;
}

export const adminGet = <T>(path: string) => call<T>('GET', path);
export const adminPost = <T>(path: string, body: unknown = {}) => call<T>('POST', path, body);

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
 * A refused sign-in signs the dashboard out; other errors keep the last data on screen.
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
      // Refused sign-ins already sent the dashboard back to the sign-in screen (session.ts).
      if (isAccessError(e)) return;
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
