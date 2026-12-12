// Google sign-in through Firebase Authentication (project in shared/firebase.ts).
// The browser signs in with Google and sends the Firebase ID token; this checks it the way
// Firebase documents for third-party JWT libraries: RS256 signature by one of Google's
// securetoken keys, audience = project id, issuer = securetoken.google.com/<project>,
// not expired, issued in the past, a non-empty subject, signed in with google.com.
import { FIREBASE_PROJECT_ID } from '../shared/firebase';
import type { Env } from './env';

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
/** Clock difference tolerated between Google and us. */
const SKEW_S = 300;

export interface GoogleJwk extends JsonWebKey {
  kid: string;
}

export interface GoogleIdentity {
  /** Stable Google account id (Firebase uid). */
  sub: string;
  email: string | null;
  emailVerified: boolean;
}

export class GoogleTokenError extends Error {}

export function firebaseProjectId(env: Env): string {
  return env.FIREBASE_PROJECT_ID?.trim() || FIREBASE_PROJECT_ID;
}

/** Operator emails allowed into /admin with Google (env ADMIN_EMAILS, comma-separated). */
export function adminEmails(env: Env): Set<string> {
  return new Set(
    (env.ADMIN_EMAILS ?? '')
      .split(/[\s,]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

// ---------- keys ----------

let keyCache: { keys: GoogleJwk[]; until: number } | null = null;

/** Google's current signing keys, cached for as long as Google says (Cache-Control max-age). */
export async function fetchGoogleKeys(): Promise<GoogleJwk[]> {
  const now = Date.now();
  if (keyCache && keyCache.until > now) return keyCache.keys;
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error(`google keys: HTTP ${res.status}`);
  const body = (await res.json()) as { keys?: GoogleJwk[] };
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
  keyCache = { keys: body.keys ?? [], until: now + Math.min(maxAge, 6 * 3600) * 1000 };
  return keyCache.keys;
}

// ---------- verification ----------

function b64urlBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(s: string): Record<string, unknown> {
  try {
    const v = JSON.parse(new TextDecoder().decode(b64urlBytes(s)));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new GoogleTokenError('malformed token');
}

/** The Google account behind a Firebase ID token; throws GoogleTokenError when it isn't valid now. */
export async function verifyFirebaseIdToken(token: unknown, projectId: string, nowMs: number, keys: () => Promise<GoogleJwk[]>): Promise<GoogleIdentity> {
  if (typeof token !== 'string' || token.length > 4096) throw new GoogleTokenError('no token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new GoogleTokenError('malformed token');
  const header = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new GoogleTokenError('bad header');

  const jwk = (await keys()).find((k) => k.kid === header.kid);
  if (!jwk) throw new GoogleTokenError('unknown key');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(parts[2]), signed);
  if (!ok) throw new GoogleTokenError('bad signature');

  const now = Math.floor(nowMs / 1000);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) throw new GoogleTokenError('wrong project');
  if (!(num(payload.exp) > now - SKEW_S)) throw new GoogleTokenError('expired');
  if (!(num(payload.iat) <= now + SKEW_S) || !(num(payload.auth_time) <= now + SKEW_S)) throw new GoogleTokenError('issued in the future');
  const sub = payload.sub;
  if (typeof sub !== 'string' || !sub || sub.length > 128) throw new GoogleTokenError('no subject');
  const provider = (payload.firebase as { sign_in_provider?: unknown } | undefined)?.sign_in_provider;
  if (provider !== 'google.com') throw new GoogleTokenError('not a Google sign-in');
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
  return { sub, email, emailVerified: payload.email_verified === true };
}
