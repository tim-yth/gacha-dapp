// On-chain money settings (deposits and withdrawals), read from the environment.
// Turned on with MONEY=on; everything else has testnet-friendly defaults except the
// deposit address and the token list, which must be set.
import { getAddress, isAddress } from 'viem';
import type { MoneyConfigDTO, MoneyNetworkDTO } from '../../shared/api-types';
import { depositAddressFor } from '../../shared/deposit-address';
import { fromTron, toTron, tronDepositAddressFor } from '../../shared/tron';
import type { Env } from '../env';

export interface MoneyToken {
  symbol: string;
  /** Checksummed contract address. */
  address: `0x${string}`;
  decimals: number;
}

/** How a network's addresses and transactions look: 'evm' (0x… addresses) or 'tron' ("T…" addresses,
 *  kept as the same 20 bytes in 0x hex inside the money code; server/money/tron-chain.ts). */
export type MoneyFamily = 'evm' | 'tron';

/** One network's settings plus the limits shared by every network. moneySettings() returns the main
 *  network's (CHAIN_ID); `networks` lists every network (main first), each a MoneySettings of its own,
 *  so the per-network code (deposits, withdrawals, sweeps) runs unchanged on any of them. */
export interface MoneySettings {
  chainId: number;
  /** Stable short id: 'bsc', 'polygon', 'base', 'ethereum'. */
  key: string;
  family: MoneyFamily;
  chainName: string;
  /** For pickers: 「BNB Chain」「Polygon」. */
  shortName: string;
  explorer: string;
  rpcUrl: string;
  /** The coin fees are paid in (BNB, POL, ETH, TRX) and its decimals (18; TRX 6). */
  nativeSymbol: string;
  nativeDecimals: number;
  /** Where test coins for the fee are given out (test networks), else null. */
  nativeFaucetUrl: string | null;
  /** The withdrawal wallet stops paying below this much of the native coin (base units). */
  minGasWei: bigint;
  /** The main network (CHAIN_ID): the one old clients and the default of every request use. */
  main: boolean;
  /** Extra headers for the network's node (TRON: TRONGRID_API_KEY as TRON-PRO-API-KEY). */
  rpcHeaders: Record<string, string>;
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
  /** Every network, the main one first (the same array on each of them). */
  networks: MoneySettings[];
}

interface ChainInfo {
  family?: MoneyFamily;
  /** Decimals of the native coin (default 18). */
  nativeDecimals?: number;
  key: string;
  name: string;
  shortName: string;
  explorer: string;
  rpc: string;
  testnet: boolean;
  native: string;
  faucet?: string;
  /** Default confirmations (env MONEY_CONFIRMATIONS / MONEY_CHAINS[].confirmations override). */
  confirmations: number;
  /** Paying stops below this much native coin (base units): a token transfer's fee with plenty of room. */
  minGasWei: bigint;
}

const milli = (n: number) => BigInt(n) * 10n ** 15n; // n × 0.001 of the native coin

/** Networks money can run on. Names are shown to players (translated in server/i18n). */
export const MONEY_CHAINS: Record<number, ChainInfo> = {
  97: {
    key: 'bsc', name: 'BNB Smart Chain 測試網', shortName: 'BNB Chain', explorer: 'https://testnet.bscscan.com',
    rpc: 'https://bsc-testnet-rpc.publicnode.com', testnet: true, native: 'BNB', faucet: 'https://www.bnbchain.org/en/testnet-faucet',
    confirmations: 12, minGasWei: 500_000_000_000_000n,
  },
  56: {
    key: 'bsc', name: 'BNB Smart Chain', shortName: 'BNB Chain', explorer: 'https://bscscan.com',
    rpc: 'https://bsc-rpc.publicnode.com', testnet: false, native: 'BNB', confirmations: 15, minGasWei: 500_000_000_000_000n,
  },
  80002: {
    key: 'polygon', name: 'Polygon Amoy 測試網', shortName: 'Polygon', explorer: 'https://amoy.polygonscan.com',
    rpc: 'https://polygon-amoy-bor-rpc.publicnode.com', testnet: true, native: 'POL', faucet: 'https://faucet.polygon.technology/',
    confirmations: 30, minGasWei: milli(20),
  },
  137: {
    key: 'polygon', name: 'Polygon', shortName: 'Polygon', explorer: 'https://polygonscan.com',
    rpc: 'https://polygon-bor-rpc.publicnode.com', testnet: false, native: 'POL', confirmations: 64, minGasWei: milli(100),
  },
  84532: {
    key: 'base', name: 'Base Sepolia 測試網', shortName: 'Base', explorer: 'https://sepolia.basescan.org',
    rpc: 'https://base-sepolia-rpc.publicnode.com', testnet: true, native: 'ETH', faucet: 'https://portal.cdp.coinbase.com/products/faucet',
    confirmations: 20, minGasWei: 100_000_000_000_000n,
  },
  8453: {
    key: 'base', name: 'Base', shortName: 'Base', explorer: 'https://basescan.org',
    rpc: 'https://base-rpc.publicnode.com', testnet: false, native: 'ETH', confirmations: 30, minGasWei: 100_000_000_000_000n,
  },
  11155111: {
    key: 'ethereum', name: 'Ethereum Sepolia 測試網', shortName: 'Ethereum', explorer: 'https://sepolia.etherscan.io',
    rpc: 'https://ethereum-sepolia-rpc.publicnode.com', testnet: true, native: 'ETH', faucet: 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia',
    confirmations: 12, minGasWei: milli(2),
  },
  1: {
    key: 'ethereum', name: 'Ethereum', shortName: 'Ethereum', explorer: 'https://etherscan.io',
    rpc: 'https://ethereum-rpc.publicnode.com', testnet: false, native: 'ETH', confirmations: 12, minGasWei: milli(5),
  },
  11155420: {
    key: 'optimism', name: 'Optimism Sepolia 測試網', shortName: 'Optimism', explorer: 'https://sepolia-optimism.etherscan.io',
    rpc: 'https://optimism-sepolia-rpc.publicnode.com', testnet: true, native: 'ETH', faucet: 'https://faucets.dev',
    confirmations: 20, minGasWei: 100_000_000_000_000n,
  },
  10: {
    key: 'optimism', name: 'Optimism', shortName: 'Optimism', explorer: 'https://optimistic.etherscan.io',
    rpc: 'https://optimism-rpc.publicnode.com', testnet: false, native: 'ETH', confirmations: 30, minGasWei: 100_000_000_000_000n,
  },
  // Arbitrum makes a block about every 0.25 s, so it takes more blocks for the same wait.
  421614: {
    key: 'arbitrum', name: 'Arbitrum Sepolia 測試網', shortName: 'Arbitrum', explorer: 'https://sepolia.arbiscan.io',
    rpc: 'https://arbitrum-sepolia-rpc.publicnode.com', testnet: true, native: 'ETH', faucet: 'https://faucets.dev',
    confirmations: 40, minGasWei: 100_000_000_000_000n,
  },
  42161: {
    key: 'arbitrum', name: 'Arbitrum One', shortName: 'Arbitrum', explorer: 'https://arbiscan.io',
    rpc: 'https://arbitrum-one-rpc.publicnode.com', testnet: false, native: 'ETH', confirmations: 120, minGasWei: 100_000_000_000_000n,
  },
  // TRON: chain ids are what TronGrid's JSON-RPC answers to eth_chainId; rpc is that JSON-RPC (reads),
  // transactions go to the HTTP API next to it (tron-chain.ts). Fees are burnt TRX for energy: paying
  // stops below 50 TRX (a USDT transfer to a new holder can burn ~30).
  3448148188: {
    family: 'tron', nativeDecimals: 6, key: 'tron', name: 'TRON Nile 測試網', shortName: 'TRON', explorer: 'https://nile.tronscan.org',
    rpc: 'https://nile.trongrid.io/jsonrpc', testnet: true, native: 'TRX', faucet: 'https://nileex.io/join/getJoinPage',
    confirmations: 20, minGasWei: 50_000_000n,
  },
  728126428: {
    family: 'tron', nativeDecimals: 6, key: 'tron', name: 'TRON', shortName: 'TRON', explorer: 'https://tronscan.org',
    rpc: 'https://api.trongrid.io/jsonrpc', testnet: false, native: 'TRX', confirmations: 20, minGasWei: 50_000_000n,
  },
};

/** A configured address in the network's own form (0x… or "T…") → 0x hex, or null. */
function parseNetworkAddress(family: MoneyFamily, raw: unknown): `0x${string}` | null {
  if (typeof raw !== 'string') return null;
  const a = raw.trim();
  if (family === 'tron') return fromTron(a);
  return isAddress(a) ? getAddress(a) : null;
}

function optionalAddress(raw: unknown, name: string): `0x${string}` | null {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) return null;
  if (typeof raw !== 'string' || !isAddress(raw.trim())) throw new Error(`${name} is not an address`);
  return getAddress(raw.trim());
}

function cents(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : fallback;
}

function parseTokens(list: unknown, where: string, family: MoneyFamily = 'evm'): MoneyToken[] {
  if (!Array.isArray(list)) throw new Error(`${where}: not a list`);
  const tokens: MoneyToken[] = (list as { symbol?: unknown; address?: unknown; decimals?: unknown }[]).map((t) => {
    if (typeof t.symbol !== 'string' || !/^[A-Z0-9]{2,10}$/.test(t.symbol)) throw new Error(`${where}: bad symbol`);
    const address = parseNetworkAddress(family, t.address);
    if (!address) throw new Error(`${where}: bad address for ${t.symbol}`);
    const decimals = Number(t.decimals);
    if (!Number.isInteger(decimals) || decimals < 2 || decimals > 36) throw new Error(`${where}: bad decimals for ${t.symbol}`);
    return { symbol: t.symbol, address, decimals };
  });
  if (tokens.length === 0) throw new Error(`${where} is empty`);
  if (new Set(tokens.map((t) => t.symbol)).size !== tokens.length) throw new Error(`${where}: a symbol twice`);
  return tokens;
}

function confirmationsOf(raw: unknown, fallback: number): number {
  return Math.max(1, Math.floor(Number(raw ?? fallback)) || fallback);
}

type Shared = Pick<
  MoneySettings,
  'minDepositCents' | 'minWithdrawCents' | 'autoWithdrawMaxCents' | 'dailyWithdrawMaxCents' | 'allowlist' | 'withdrawAddressDelayMs' | 'rollover'
>;

function network(chainId: number, chain: ChainInfo, main: boolean, shared: Shared, networks: MoneySettings[], own: {
  rpcUrl?: string; depositAddress: `0x${string}`; tokens: MoneyToken[]; confirmations: number;
  depositFactory: `0x${string}` | null; depositForwarder: `0x${string}` | null;
  /** This network's own minimum deposit (e.g. TRON, where sweeping a small deposit costs more than it is worth). */
  minDepositCents?: number; rpcHeaders?: Record<string, string>;
}): MoneySettings {
  return {
    chainId,
    key: chain.key,
    family: chain.family ?? 'evm',
    chainName: chain.name,
    shortName: chain.shortName,
    explorer: chain.explorer,
    rpcUrl: own.rpcUrl?.trim() || chain.rpc,
    nativeSymbol: chain.native,
    nativeDecimals: chain.nativeDecimals ?? 18,
    nativeFaucetUrl: chain.testnet ? (chain.faucet ?? null) : null,
    minGasWei: chain.minGasWei,
    main,
    depositAddress: own.depositAddress,
    tokens: own.tokens,
    confirmations: own.confirmations,
    testTokens: chain.testnet,
    depositFactory: own.depositFactory,
    depositForwarder: own.depositForwarder,
    ...shared,
    ...(own.minDepositCents !== undefined ? { minDepositCents: own.minDepositCents } : {}),
    rpcHeaders: own.rpcHeaders ?? {},
    networks,
  };
}

/** Money settings of the main network (with every network in `networks`), or null when MONEY is not
 *  'on' or the settings are incomplete (logged). A broken MONEY_CHAINS entry turns money off too,
 *  rather than silently dropping a network players may have sent money on. */
export function moneySettings(env: Env): MoneySettings | null {
  if ((env.MONEY ?? '').trim().toLowerCase() !== 'on') return null;
  try {
    const chainId = Number(env.CHAIN_ID ?? 97);
    const chain = MONEY_CHAINS[chainId];
    if (!chain) throw new Error(`unsupported CHAIN_ID ${env.CHAIN_ID}`);
    // The main network keeps the wallet sign-in and the free test credits: an EVM network.
    if ((chain.family ?? 'evm') !== 'evm') throw new Error(`CHAIN_ID ${chainId} must be an EVM network`);
    // A main chain needs MODE=mainnet spelled out: in test mode new accounts get free credits,
    // which must never be withdrawable as real coins (and a test chain never runs in mainnet mode).
    const testMode = (env.MODE ?? 'testnet').trim().toLowerCase() !== 'mainnet';
    if (chain.testnet !== testMode) throw new Error(`CHAIN_ID ${chainId} does not match MODE ${env.MODE ?? '(unset)'}`);
    if (!env.DEPOSIT_ADDRESS || !isAddress(env.DEPOSIT_ADDRESS)) throw new Error('DEPOSIT_ADDRESS missing or invalid');
    const tokens = parseTokens(JSON.parse(env.MONEY_TOKENS ?? '[]'), 'MONEY_TOKENS');
    const allow = (env.MONEY_ALLOWLIST ?? '')
      .split(/[\s,]+/)
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean);
    const shared: Shared = {
      minDepositCents: cents(env.MONEY_MIN_DEPOSIT, 100),
      minWithdrawCents: cents(env.MONEY_MIN_WITHDRAW, 100),
      autoWithdrawMaxCents: cents(env.MONEY_AUTO_WITHDRAW_MAX, 50_000),
      dailyWithdrawMaxCents: cents(env.MONEY_DAILY_WITHDRAW_MAX, 500_000),
      allowlist: allow.length ? new Set(allow) : null,
      withdrawAddressDelayMs: Math.max(0, Math.floor(Number(env.WITHDRAW_ADDRESS_DELAY_MINUTES ?? (chain.testnet ? 10 : 1440)) || 0)) * 60_000,
      rollover: Math.max(0, Number(env.DEPOSIT_ROLLOVER ?? 1) || 0),
    };
    const networks: MoneySettings[] = [];
    const depositAddress = getAddress(env.DEPOSIT_ADDRESS);
    networks.push(
      network(chainId, chain, true, shared, networks, {
        rpcUrl: env.CHAIN_RPC_URL,
        depositAddress,
        tokens,
        confirmations: confirmationsOf(env.MONEY_CONFIRMATIONS, 12),
        depositFactory: optionalAddress(env.DEPOSIT_FACTORY, 'DEPOSIT_FACTORY'),
        depositForwarder: optionalAddress(env.DEPOSIT_FORWARDER, 'DEPOSIT_FORWARDER'),
      }),
    );
    // More networks: MONEY_CHAINS='[{"chainId":80002,"tokens":[…],"depositFactory":"0x…","depositForwarder":"0x…",
    // "confirmations":30,"rpcUrl":"…","depositAddress":"0x…"}]' (depositAddress defaults to DEPOSIT_ADDRESS).
    const extra = JSON.parse(env.MONEY_CHAINS?.trim() || '[]') as Record<string, unknown>[];
    if (!Array.isArray(extra)) throw new Error('MONEY_CHAINS is not a list');
    for (const e of extra) {
      const id = Number(e.chainId);
      const info = MONEY_CHAINS[id];
      if (!info) throw new Error(`MONEY_CHAINS: unsupported chainId ${String(e.chainId)}`);
      if (info.testnet !== testMode) throw new Error(`MONEY_CHAINS: chainId ${id} does not match MODE ${env.MODE ?? '(unset)'}`);
      if (networks.some((n) => n.chainId === id || n.key === info.key)) throw new Error(`MONEY_CHAINS: chainId ${id} twice`);
      // A contract wallet (e.g. a Safe) at DEPOSIT_ADDRESS on one network isn't ours on another: on main
      // networks every network names its own shared deposit address.
      if (!testMode && !e.depositAddress) throw new Error(`MONEY_CHAINS[${id}]: depositAddress is required on main networks`);
      const family = info.family ?? 'evm';
      const own = (field: string): `0x${string}` | null => {
        const raw = e[field];
        if (raw === undefined || raw === null || raw === '') return null;
        const a = parseNetworkAddress(family, raw);
        if (!a) throw new Error(`MONEY_CHAINS[${id}].${field} is not an address`);
        return a;
      };
      const factory = own('depositFactory');
      const forwarder = own('depositForwarder');
      if (!factory !== !forwarder) throw new Error(`MONEY_CHAINS[${id}]: depositFactory and depositForwarder go together`);
      networks.push(
        network(id, info, false, shared, networks, {
          rpcUrl: typeof e.rpcUrl === 'string' ? e.rpcUrl : undefined,
          // The same 20 bytes are the same key's account on TRON too.
          depositAddress: own('depositAddress') ?? depositAddress,
          tokens: parseTokens(e.tokens, `MONEY_CHAINS[${id}].tokens`, family),
          minDepositCents: e.minDeposit === undefined ? undefined : cents(String(e.minDeposit), shared.minDepositCents),
          rpcHeaders: family === 'tron' && env.TRONGRID_API_KEY?.trim() ? { 'TRON-PRO-API-KEY': env.TRONGRID_API_KEY.trim() } : {},
          confirmations: confirmationsOf(e.confirmations, info.confirmations),
          depositFactory: factory,
          depositForwarder: forwarder,
        }),
      );
    }
    return networks[0];
  } catch (e) {
    console.error('[money] settings', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Settings for following what is still in flight on a network that was taken out of MONEY_CHAINS (cron
 *  only): its chain details from the table, no tokens and no deposit contracts, so nothing new is credited,
 *  swept or paid there. null when the network is configured, unknown, or of the other mode. */
export function retiredNetwork(s: MoneySettings, chainId: number): MoneySettings | null {
  const info = MONEY_CHAINS[chainId];
  if (!info || networkSettings(s, chainId) || info.testnet !== s.testTokens) return null;
  return {
    ...s,
    chainId,
    key: info.key,
    chainName: info.name,
    shortName: info.shortName,
    explorer: info.explorer,
    rpcUrl: info.rpc,
    family: info.family ?? 'evm',
    nativeSymbol: info.native,
    nativeDecimals: info.nativeDecimals ?? 18,
    nativeFaucetUrl: null,
    minGasWei: info.minGasWei,
    main: false,
    // A configured network of the same family carries the node key (TRONGRID_API_KEY), if any.
    rpcHeaders: s.networks.find((n) => n.family === (info.family ?? 'evm'))?.rpcHeaders ?? {},
    tokens: [],
    confirmations: info.confirmations,
    depositFactory: null,
    depositForwarder: null,
  };
}

/** One network's settings (any network's settings can look up the others); null when it isn't configured. */
export function networkSettings(s: MoneySettings, chainId: number): MoneySettings | null {
  return s.networks.find((n) => n.chainId === chainId) ?? null;
}

// ---------- addresses and links in each network's own form ----------

/** An address as people see and type it on this network: 0x… (checksummed) or "T…". */
export function showAddress(s: Pick<MoneySettings, 'family'>, address: string): string {
  return s.family === 'tron' ? toTron(address) : getAddress(address);
}

/** A typed or pasted address on this network → 0x hex, or null when it isn't one (the zero address never is). */
export function readAddress(s: Pick<MoneySettings, 'family'>, raw: unknown): `0x${string}` | null {
  const a = parseNetworkAddress(s.family, raw);
  return a && !/^0x0{40}$/i.test(a) ? a : null;
}

/** Explorer links. Templates for clients: {hash} = the 0x transaction hash, {txid} = without 0x, {address} = showAddress(). */
export function explorerTemplates(s: Pick<MoneySettings, 'family' | 'explorer'>): { tx: string; address: string } {
  const base = s.explorer.replace(/\/+$/, '');
  return s.family === 'tron'
    ? { tx: `${base}/#/transaction/{txid}`, address: `${base}/#/address/{address}` }
    : { tx: `${base}/tx/{hash}`, address: `${base}/address/{address}` };
}

export function txUrl(s: Pick<MoneySettings, 'family' | 'explorer'>, hash: string): string {
  return explorerTemplates(s).tx.replace('{hash}', hash).replace('{txid}', hash.replace(/^0x/, ''));
}

export function addressUrl(s: Pick<MoneySettings, 'family' | 'explorer'>, address: string): string {
  return explorerTemplates(s).address.replace('{address}', showAddress(s, address));
}

/** The account's personal deposit address on this network (needs depositFactory and depositForwarder). */
export function personalAddressFor(s: MoneySettings, accountId: string): `0x${string}` {
  if (!s.depositFactory || !s.depositForwarder) throw new Error(`no deposit contracts on ${s.chainId}`);
  return s.family === 'tron'
    ? tronDepositAddressFor(s.depositFactory, s.depositForwarder, accountId)
    : depositAddressFor(s.depositFactory, s.depositForwarder, accountId);
}

export function moneyNetworkDto(n: MoneySettings): MoneyNetworkDTO {
  const links = explorerTemplates(n);
  return {
    chainId: n.chainId,
    key: n.key,
    family: n.family,
    chainName: n.chainName,
    shortName: n.shortName,
    explorer: n.explorer,
    explorerTx: links.tx,
    explorerAddress: links.address,
    nativeSymbol: n.nativeSymbol,
    nativeDecimals: n.nativeDecimals,
    nativeFaucetUrl: n.nativeFaucetUrl,
    depositAddress: showAddress(n, n.depositAddress),
    tokens: n.tokens.map((t) => ({ symbol: t.symbol, address: showAddress(n, t.address), decimals: t.decimals })),
    confirmations: n.confirmations,
    minDeposit: n.minDepositCents / 100,
    testTokens: n.testTokens,
    personalAddresses: !!(n.depositFactory && n.depositForwarder),
  };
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
    networks: s.networks.map(moneyNetworkDto),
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
