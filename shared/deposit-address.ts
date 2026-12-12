// Per-account deposit addresses. Each account gets its own address on each chain: an EIP-1167
// clone of StarBoxDepositForwarder that StarBoxDepositFactory deploys with CREATE2
// (contracts/deposits/). The address is known before anything is deployed, so it can be shown
// right away; money sent there waits in it until the sweeper moves it to the withdrawal wallet.
// Server (assigning addresses, matching deposits) and the sweeper both use these functions.
import { concat, getAddress, getContractAddress, keccak256, toHex } from 'viem';
import type { Hex } from 'viem';

/** CREATE2 salt of an account's address: the same account always gets the same address. */
export function depositSalt(accountId: string): Hex {
  return keccak256(toHex(`starbox-deposit:${accountId}`));
}

/** Creation code of an EIP-1167 minimal proxy to `implementation` (OpenZeppelin Clones). */
export function cloneInitCode(implementation: `0x${string}`): Hex {
  return concat(['0x3d602d80600a3d3981f3363d3d373d3d3d363d73', getAddress(implementation), '0x5af43d82803e903d91602b57fd5bf3']);
}

/** The account's deposit address for this factory and forwarder implementation (checksummed). */
export function depositAddressFor(factory: `0x${string}`, implementation: `0x${string}`, accountId: string): `0x${string}` {
  return getContractAddress({ opcode: 'CREATE2', from: getAddress(factory), salt: depositSalt(accountId), bytecode: cloneInitCode(implementation) });
}
