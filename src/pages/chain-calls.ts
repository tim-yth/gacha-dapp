// Data for the few token calls Voxa Bet asks the player's wallet to send (deposit transfer,
// balance check, test-coin faucet). Loaded on demand by wallets.ts, so the encoding code
// only downloads when someone actually deposits.
import { encodeFunctionData, erc20Abi, parseUnits } from 'viem';

type Hex = `0x${string}`;

const FAUCET_ABI = [
  { type: 'function', name: 'faucet', inputs: [], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'nextFaucetAt', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
] as const;

/** 12.5 USDT (2 decimals) → token base units. */
export function toRaw(amount: number, decimals: number): bigint {
  return parseUnits(amount.toFixed(2), decimals);
}

// Addresses go in lowercase: always valid, whatever case the caller had.

/** transfer(to, raw) */
export function transferData(to: string, raw: bigint): Hex {
  return encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to.toLowerCase() as Hex, raw] });
}

/** balanceOf(owner) */
export function balanceOfData(owner: string): Hex {
  return encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [owner.toLowerCase() as Hex] });
}

/** faucet() — test tokens only: mints test coins to the caller. */
export function faucetData(): Hex {
  return encodeFunctionData({ abi: FAUCET_ABI, functionName: 'faucet' });
}

/** Call data for nextFaucetAt(owner): when this wallet may use faucet() again (unix seconds). */
export function nextFaucetAtData(owner: string): Hex {
  return encodeFunctionData({ abi: FAUCET_ABI, functionName: 'nextFaucetAt', args: [owner as Hex] });
}
