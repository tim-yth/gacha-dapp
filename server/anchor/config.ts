// Anchoring settings, read from the environment (wrangler.toml for the website,
// wrangler.money.toml for the cron worker). Turned on with ANCHOR=on.
import { getAddress, isAddress } from 'viem';
import { ANCHOR_CHAINS } from '../../shared/anchor';
import type { Env } from '../env';

export interface AnchorSettings {
  chainId: number;
  chainName: string;
  explorer: string;
  rpcUrl: string;
  /** StarBoxAnchor address (checksummed). */
  contract: `0x${string}`;
  /** A new batch is signed at most this often (ms); the cron's anchor job runs every 5 minutes (server/money/cron-plan.ts). */
  intervalMs: number;
  /** Records per batch at most. */
  batchMax: number;
  /** Blocks on top of the anchor transaction before it counts as done. */
  confirmations: number;
}

export const DEFAULT_INTERVAL_MINUTES = 10;
export const BATCH_MAX = 1000;
const CONFIRMATIONS = 12;

/** Anchoring settings, or null when ANCHOR is not 'on' or the settings are incomplete (logged). */
export function anchorSettings(env: Env): AnchorSettings | null {
  if ((env.ANCHOR ?? '').trim().toLowerCase() !== 'on') return null;
  try {
    const chainId = Number(env.ANCHOR_CHAIN_ID?.trim() || 97);
    const chain = ANCHOR_CHAINS[chainId];
    if (!chain) throw new Error(`unsupported ANCHOR_CHAIN_ID ${env.ANCHOR_CHAIN_ID}`);
    if (!env.ANCHOR_CONTRACT || !isAddress(env.ANCHOR_CONTRACT)) throw new Error('ANCHOR_CONTRACT missing or invalid');
    const minutes = Number(env.ANCHOR_INTERVAL_MINUTES?.trim() || DEFAULT_INTERVAL_MINUTES);
    // CHAIN_RPC_URL belongs to the money chain; only reuse it when anchoring is on the same chain.
    const sameChain = Number(env.CHAIN_ID ?? 97) === chainId;
    return {
      chainId,
      chainName: chain.name,
      explorer: chain.explorer,
      rpcUrl: (sameChain && env.CHAIN_RPC_URL?.trim()) || chain.rpc,
      contract: getAddress(env.ANCHOR_CONTRACT),
      intervalMs: Math.round((Number.isFinite(minutes) && minutes >= 1 ? minutes : DEFAULT_INTERVAL_MINUTES) * 60_000),
      batchMax: BATCH_MAX,
      confirmations: CONFIRMATIONS,
    };
  } catch (e) {
    console.error('[anchor] settings', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Whole minutes between batches (what the app tells players to expect). */
export function intervalMinutes(s: AnchorSettings): number {
  return Math.round(s.intervalMs / 60_000);
}
