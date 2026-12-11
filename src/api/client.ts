// Typed fetch wrapper for the same-origin /api (see shared/api-types.ts).
// Owned by the backend agent; game screens use it through src/game-kit.
//
// Every successful response that carries a top-level `balance` (rounds, sell,
// faucet) is reported to the account store, and NO_SESSION failures trigger a
// session re-boot, so callers never have to refetch /api/me for those.
import type { ApiError, ErrorCode } from '../../shared/api-types';
import { getLocale, t } from '../lib/i18n';

export class ApiFailure extends Error {
  code: ErrorCode;
  status: number;
  body: unknown;
  constructor(code: ErrorCode, message: string, status: number, body: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.body = body;
  }
}

export interface ApiHooks {
  /** A response carried the player's balance. */
  onBalance?: (balance: number) => void;
  /** The session cookie is missing or expired. */
  onNoSession?: () => void;
}

let hooks: ApiHooks = {};
/** Bumped on sign-in / logout so late responses of the previous account are ignored. */
let epoch = 0;

export function setApiHooks(next: ApiHooks): void {
  hooks = next;
}

export function bumpSessionEpoch(): void {
  epoch++;
}

async function request<T>(
  method: 'GET' | 'POST', path: string, body?: unknown, signal?: AbortSignal, extraHeaders?: Record<string, string>,
): Promise<T> {
  const startEpoch = epoch;
  let res: Response;
  try {
    // x-lang: the server answers error messages in the player's language.
    const headers: Record<string, string> = { 'x-lang': getLocale(), ...extraHeaders };
    if (body !== undefined) headers['content-type'] = 'application/json';
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiFailure('INTERNAL', t('連線不穩，請稍後再試。'), 0, null);
  }
  const data = (await res.json().catch(() => null)) as (T & { ok?: boolean }) | ApiError | null;
  if (!res.ok || !data || (data as { ok?: boolean }).ok === false) {
    const err = (data as ApiError | null)?.error;
    const code = err?.code ?? 'INTERNAL';
    if (code === 'NO_SESSION' && startEpoch === epoch) hooks.onNoSession?.();
    throw new ApiFailure(code, err?.message ?? t('系統忙碌，請稍後再試。'), res.status, data);
  }
  const balance = (data as { balance?: unknown }).balance;
  if (typeof balance === 'number' && startEpoch === epoch) hooks.onBalance?.(balance);
  return data as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal, headers?: Record<string, string>) => request<T>('GET', path, undefined, signal, headers),
  post: <T>(path: string, body: unknown = {}, signal?: AbortSignal, headers?: Record<string, string>) =>
    request<T>('POST', path, body, signal, headers),
};
