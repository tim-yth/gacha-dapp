// Typed fetch wrapper for the same-origin /api (see shared/api-types.ts).
// Owned by the backend agent; game screens use it through src/game-kit.
import type { ApiError, ErrorCode } from '../../shared/api-types';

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

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiFailure('INTERNAL', '連線不穩，請稍後再試。', 0, null);
  }
  const data = (await res.json().catch(() => null)) as (T & { ok?: boolean }) | ApiError | null;
  if (!res.ok || !data || (data as { ok?: boolean }).ok === false) {
    const err = (data as ApiError | null)?.error;
    throw new ApiFailure(err?.code ?? 'INTERNAL', err?.message ?? '系統忙碌，請稍後再試。', res.status, data);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body: unknown = {}, signal?: AbortSignal) => request<T>('POST', path, body, signal),
};
