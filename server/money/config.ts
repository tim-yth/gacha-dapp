// On-chain money settings (deposits and withdrawals), read from the environment.
// Turned on with MONEY=on; everything else has testnet-friendly defaults except the
// deposit address and the token list, which must be set.
import { getAddress, isAddress } from 'viem';
import type { MoneyConfigDTO } from '../../shared/api-types';
import type { Env } from '../env';

export interface MoneyToken {
  symbol: string;
  /** Checksummed contract address. */
  address: `0x${string}`;
  decimals: number;
}

export interface MoneySettings {
  chainId: number;
  chainName: string;
  explorer: string;
  rpcUrl: string;
  depositAddress: `0x${string}`;
  tokens: MoneyToken[];
  confirmations: number;
  minDepositCents: number;
  minWithdrawCents: number;
  autoWithdrawMaxCents: number;
  dailyWithdrawMaxCents: number;
  /** Lowercase wallet addresses or Google emails allowed to deposit and withdraw; null = every signed-in account. */
  allowlist: Set<string> | null;
  /** Test network tokens with a public faucet(). */
  testTokens: boolean;
  /** Per-account deposit addresses (shared/deposit-address.ts): StarBoxDepositFactory and its forwarder
   *  implementation (env DEPOSIT_FACTORY, DEPOSIT_FORWARDER). null = only the shared depositAddress. */
  depositFactory: `0x${string}` | null;
  depositForwarder: `0x${string}` | null;
  /** A newly added withdrawal address can be used after this long (env WITHDRAW_ADDRESS_DELAY_MINUTES). */
  withdrawAddressDelayMs: number;
  /** Deposited money must be staked this many times over before it can be withdrawn (env DEPOSIT_ROLLOVER; 0 = off). */
  rollover: number;
}

const CHAINS: Record<number, { name: string; explorer: string; rpc: string; testnet: boolean }> = {
  97: { name: 'BNB Smart Chain 測試網', explorer: 'https://testnet.bscscan.com', rpc: 'https://bsc-testnet-rpc.publicnode.com', testnet: true },
  56: { name: 'BNB Smart Chain', explorer: 'https://bscscan.com', rpc: 'https://bsc-rpc.publicnode.com', testnet: false },
};

function optionalAddress(raw: string | undefined, name: string): `0x${string}` | null {
  if (!raw?.trim()) return null;
  if (!isAddress(raw.trim())) throw new Error(`${name} is not an address`);
  return getAddress(raw.trim());
}

function cents(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : fallback;
}

/** Money settings, or null when MONEY is not 'on' or the settings are incomplete (logged once per isolate). */
export function moneySettings(env: Env): MoneySettings | null {
  if ((env.MONEY ?? '').trim().toLowerCase() !== 'on') return null;
  try {
    const chainId = Number(env.CHAIN_ID ?? 97);
    const chain = CHAINS[chainId];
    if (!chain) throw new Error(`unsupported CHAIN_ID ${env.CHAIN_ID}`);
    // A main chain needs MODE=mainnet spelled out: in test mode new accounts get free credits,
    // which must never be withdrawable as real coins (and a test chain never runs in mainnet mode).
    const testMode = (env.MODE ?? 'testnet').trim().toLowerCase() !== 'mainnet';
    if (chain.testnet !== testMode) throw new Error(`CHAIN_ID ${chainId} does not match MODE ${env.MODE ?? '(unset)'}`);
    if (!env.DEPOSIT_ADDRESS || !isAddress(env.DEPOSIT_ADDRESS)) throw new Error('DEPOSIT_ADDRESS missing or invalid');
    const list = JSON.parse(env.MONEY_TOKENS ?? '[]') as { symbol?: unknown; address?: unknown; decimals?: unknown }[];
    const tokens: MoneyToken[] = list.map((t) => {
      if (typeof t.symbol !== 'string' || !/^[A-Z0-9]{2,10}$/.test(t.symbol)) throw new Error('MONEY_TOKENS: bad symbol');
      if (typeof t.address !== 'string' || !isAddress(t.address)) throw new Error(`MONEY_TOKENS: bad address for ${t.symbol}`);
      const decimals = Number(t.decimals);
      if (!Number.isInteger(decimals) || decimals < 2 || decimals > 36) throw new Error(`MONEY_TOKENS: bad decimals for ${t.symbol}`);
      return { symbol: t.symbol, address: getAddress(t.address), decimals };
    });
    if (tokens.length === 0) throw new Error('MONEY_TOKENS is empty');
    const allow = (env.MONEY_ALLOWLIST ?? '')
      .split(/[\s,]+/)
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean);
    return {
      chainId,
      chainName: chain.name,
      explorer: chain.explorer,
      rpcUrl: env.CHAIN_RPC_URL?.trim() || chain.rpc,
      depositAddress: getAddress(env.DEPOSIT_ADDRESS),
      tokens,
      confirmations: Math.max(1, Math.floor(Number(env.MONEY_CONFIRMATIONS ?? 12)) || 12),
      minDepositCents: cents(env.MONEY_MIN_DEPOSIT, 100),
      minWithdrawCents: cents(env.MONEY_MIN_WITHDRAW, 100),
      autoWithdrawMaxCents: cents(env.MONEY_AUTO_WITHDRAW_MAX, 50_000),
      dailyWithdrawMaxCents: cents(env.MONEY_DAILY_WITHDRAW_MAX, 500_000),
      allowlist: allow.length ? new Set(allow) : null,
      testTokens: chain.testnet,
      depositFactory: optionalAddress(env.DEPOSIT_FACTORY, 'DEPOSIT_FACTORY'),
      depositForwarder: optionalAddress(env.DEPOSIT_FORWARDER, 'DEPOSIT_FORWARDER'),
      withdrawAddressDelayMs: Math.max(0, Math.floor(Number(env.WITHDRAW_ADDRESS_DELAY_MINUTES ?? (chain.testnet ? 10 : 1440)) || 0)) * 60_000,
      rollover: Math.max(0, Number(env.DEPOSIT_ROLLOVER ?? 1) || 0),
    };
  } catch (e) {
    console.error('[money] settings', e instanceof Error ? e.message : e);
    return null;
  }
}

export function moneyConfigDto(s: MoneySettings | null): MoneyConfigDTO | null {
  if (!s) return null;
  return {
    chainId: s.chainId,
    chainName: s.chainName,
    explorer: s.explorer,
    depositAddress: s.depositAddress,
    tokens: s.tokens.map((t) => ({ symbol: t.symbol, address: t.address, decimals: t.decimals })),
    confirmations: s.confirmations,
    minDeposit: s.minDepositCents / 100,
    minWithdraw: s.minWithdrawCents / 100,
    autoWithdrawMax: s.autoWithdrawMaxCents / 100,
    dailyWithdrawMax: s.dailyWithdrawMaxCents / 100,
    testTokens: s.testTokens,
    personalAddresses: !!(s.depositFactory && s.depositForwarder),
    withdrawAddressDelayMinutes: Math.round(s.withdrawAddressDelayMs / 60_000),
    rollover: s.rollover,
  };
}

/** The parts of an account that decide whether it may use money. */
export interface MoneyAccount {
  kind: string;
  address: string | null;
  email?: string | null;
}

/** May this account deposit and withdraw? Wallet accounts (by address) and Google accounts (by
 *  email), compared lowercase with MONEY_ALLOWLIST when it is set; guests never. */
export function moneyAllowed(s: MoneySettings, account: MoneyAccount | null): boolean {
  if (!account) return false;
  const key = account.kind === 'wallet' ? account.address : account.kind === 'google' ? account.email : null;
  if (!key) return false;
  return !s.allowlist || s.allowlist.has(key.trim().toLowerCase());
}

export function tokenBySymbol(s: MoneySettings, symbol: unknown): MoneyToken | null {
  return s.tokens.find((t) => t.symbol === symbol) ?? null;
}

export function tokenByAddress(s: MoneySettings, address: string): MoneyToken | null {
  const a = address.toLowerCase();
  return s.tokens.find((t) => t.address.toLowerCase() === a) ?? null;
}

/** Token base units → cents, rounded down (dust below a cent is not credited). */
export function rawToCents(raw: bigint, decimals: number): number {
  const c = raw / 10n ** BigInt(decimals - 2);
  // Anything this large is not a real deposit; refuse rather than lose precision.
  return c > BigInt(Number.MAX_SAFE_INTEGER) ? -1 : Number(c);
}

export function centsToRaw(cents: number, decimals: number): bigint {
  return BigInt(cents) * 10n ** BigInt(decimals - 2);
}
