// The chain client for a network, by its family: EVM networks (chain.ts, sweep-chain.ts) or TRON
// (tron-chain.ts). The website, the cron worker and scripts all get theirs from here.
import type { ChainClient } from './chain';
import { viemChain } from './chain';
import type { MoneySettings } from './config';
import type { SweepChain } from './sweep-chain';
import { viemSweepChain } from './sweep-chain';
import { tronChain, tronSweepChain } from './tron-chain';

export function moneyChain(s: MoneySettings, hotKey?: string): ChainClient {
  return s.family === 'tron' ? tronChain(s, hotKey) : viemChain(s, hotKey);
}

export function moneySweepChain(s: MoneySettings, sweepKey?: string): SweepChain {
  return s.family === 'tron' ? tronSweepChain(s, sweepKey) : viemSweepChain(s, sweepKey);
}
