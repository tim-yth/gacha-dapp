// Wallet sign-in signatures from smart wallets (Coinbase Smart Wallet / Base Account and other
// contract accounts). An ordinary wallet's signature is checked locally (server/auth.ts); a
// smart wallet's can only be checked by asking its contract on the chain the message names:
// ERC-1271 (deployed account) or ERC-6492 (an account not deployed yet wraps its signature with
// the factory call that would create it). viem's verifyMessage does both through one eth_call.
import { createPublicClient, http } from 'viem';
import type { Env } from './env';

/** Networks a sign-in message may name, with a public node each (override: SIGNIN_RPC_URLS). */
export const SIGN_IN_CHAINS: Readonly<Record<number, { name: string; rpc: string }>> = {
  8453: { name: 'Base', rpc: 'https://mainnet.base.org' },
  1: { name: 'Ethereum', rpc: 'https://ethereum-rpc.publicnode.com' },
  56: { name: 'BNB Smart Chain', rpc: 'https://bsc-rpc.publicnode.com' },
  97: { name: 'BNB Smart Chain Testnet', rpc: 'https://bsc-testnet-rpc.publicnode.com' },
};

export function isSignInChain(chainId: unknown): chainId is number {
  return typeof chainId === 'number' && Object.hasOwn(SIGN_IN_CHAINS, chainId);
}

/** RPC for checking a smart wallet's signature on `chainId`: SIGNIN_RPC_URLS {"8453":"https://…"},
 *  else CHAIN_RPC_URL when it serves that chain (CHAIN_ID), else the public node. */
export function signInRpcUrl(env: Env, chainId: number): string {
  if (env.SIGNIN_RPC_URLS) {
    try {
      const map = JSON.parse(env.SIGNIN_RPC_URLS) as Record<string, unknown>;
      const url = map[String(chainId)];
      if (typeof url === 'string' && /^https:\/\//.test(url.trim())) return url.trim();
    } catch {
      console.error('[auth] SIGNIN_RPC_URLS is not valid JSON');
    }
  }
  if (env.CHAIN_RPC_URL?.trim() && Number(env.CHAIN_ID ?? 97) === chainId) return env.CHAIN_RPC_URL.trim();
  return SIGN_IN_CHAINS[chainId]!.rpc;
}

export interface ContractSignatureArgs {
  chainId: number;
  rpcUrl: string;
  address: `0x${string}`;
  message: string;
  signature: `0x${string}`;
}

/** true = the wallet's contract accepts the signature, false = it doesn't; throws when the chain can't be reached. */
export type ContractSignatureCheck = (args: ContractSignatureArgs) => Promise<boolean>;

export const viemContractSignature: ContractSignatureCheck = async ({ rpcUrl, address, message, signature }) => {
  const client = createPublicClient({ transport: http(rpcUrl, { retryCount: 1, timeout: 10_000 }) });
  return client.verifyMessage({ address, message, signature });
};
