// Limits, mode and the public ConfigDTO.
import type { ConfigDTO } from '../shared/api-types';
import type { Env } from './env';
import type { Lang } from './i18n';
import { DEFAULT_LANG, t } from './i18n';
import { moneyConfigDto, moneySettings } from './money/config';

export const LIMITS = {
  minBetCents: 10,
  maxBetCents: 100_000,
  /** Largest payout of one round: testnet 1,000,000.00 (long-tail games stay playable), mainnet 100,000.00. */
  maxPayoutCents: { testnet: 100_000_000, mainnet: 10_000_000 },
  /** Starting balance of a new account (testnet only). */
  grantCents: 10_000,
  faucetCents: 10_000,
  faucetCooldownMs: 60 * 60_000,
  buybackMs: 72 * 3_600_000,
  sessionMs: 180 * 86_400_000,
  siweNonceMs: 10 * 60_000,
  /** Per account: start/act/wait requests per window. */
  roundRequests: { limit: 20, windowMs: 10_000 },
  /** Per IP: new guest accounts per window. */
  newGuests: { limit: 30, windowMs: 3_600_000 },
  /** Per account: deposit reports / withdrawal requests / money list reads. */
  moneyWrites: { limit: 10, windowMs: 60_000 },
  moneyReads: { limit: 40, windowMs: 60_000 },
} as const;

export function isTestnet(env: Env): boolean {
  return (env.MODE ?? 'testnet').trim().toLowerCase() !== 'mainnet';
}

export function networkFor(env: Env): ConfigDTO['network'] {
  return isTestnet(env) ? { chainId: 97, name: 'BNB Smart Chain 測試網' } : { chainId: 56, name: 'BNB Smart Chain' };
}

export function maxPayoutCents(env: Env): number {
  return isTestnet(env) ? LIMITS.maxPayoutCents.testnet : LIMITS.maxPayoutCents.mainnet;
}

export async function isPaused(db: D1Database): Promise<boolean> {
  const row = await db.prepare(`SELECT value FROM admin_flags WHERE key = 'paused'`).first<{ value: string }>();
  return row?.value === '1';
}

/** Network names are shown to players, so they come in the player's language. */
export function configDto(env: Env, paused: boolean, lang: Lang = DEFAULT_LANG): ConfigDTO {
  const testnet = isTestnet(env);
  const network = networkFor(env);
  const money = moneyConfigDto(moneySettings(env));
  return {
    mode: testnet ? 'testnet' : 'mainnet',
    network: { ...network, name: t(lang, network.name) },
    currency: 'USDT',
    minBet: LIMITS.minBetCents / 100,
    maxBet: LIMITS.maxBetCents / 100,
    maxPayout: maxPayoutCents(env) / 100,
    buybackHours: LIMITS.buybackMs / 3_600_000,
    faucet: testnet ? { amount: LIMITS.faucetCents / 100, cooldownMinutes: LIMITS.faucetCooldownMs / 60_000 } : null,
    paused,
    money: money && { ...money, chainName: t(lang, money.chainName), networks: money.networks.map((n) => ({ ...n, chainName: t(lang, n.chainName) })) },
  };
}
