// Region checks driven by GEO_BLOCK: off | log (record the country) | enforce (451 on money actions).
import type { AccountRow } from './db';
import type { C } from './env';
import { fail, MSG } from './errors';
import { BLOCKED_COUNTRIES } from './geo-block';

export type GeoMode = 'off' | 'log' | 'enforce';

export function geoMode(c: C): GeoMode {
  const v = (c.env.GEO_BLOCK ?? 'off').trim().toLowerCase();
  return v === 'log' || v === 'enforce' ? v : 'off';
}

export function countryOf(c: C): string | null {
  const v = (c.req.header('cf-ipcountry') ?? '').trim().toUpperCase();
  return /^[A-Z0-9]{2}$/.test(v) ? v : null;
}

/** Start / act / sell only. */
export function enforceGeo(c: C): void {
  if (geoMode(c) !== 'enforce') return;
  const country = countryOf(c);
  if (country && BLOCKED_COUNTRIES.includes(country)) fail(451, 'GEO_BLOCKED', MSG.geo);
}

/** log / enforce: remember the last country seen for the account. */
export async function recordCountry(c: C, account: AccountRow): Promise<void> {
  if (geoMode(c) === 'off') return;
  const country = countryOf(c);
  if (!country || account.country === country) return;
  await c.env.DB.prepare(`UPDATE accounts SET country = ? WHERE id = ?`).bind(country, account.id).run();
  account.country = country;
}
