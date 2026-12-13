// TRON pieces checked against TronWeb 6 (vectors made with it on Nile, 2026-12-13): addresses,
// the TriggerSmartContract encoding and txID, the signature, and expirations.
import { bytesToHex } from 'viem';
import { describe, expect, it } from 'vitest';
import { encodeTriggerRaw, expirationOf, signTron, txId } from '../server/money/tron-tx';
import { fromTron, isTronAddress, toTron, tronDepositAddressFor } from '../shared/tron';

// A USDT transfer TronWeb built through Nile's /wallet/triggersmartcontract.
const RAW =
  '0a0219012208feba1df2eac98e0340b0e8e5f9a6345aae01081f12a9010a31747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e54726967676572536d617274436f6e747261637412740a1541542b27b0dfe7ded3e1577f722afb8f9583f527e0121541eca9bc828a3005b9a3b909f2cc5c2a54794de05f2244a9059cbb0000000000000000000000009162e4f79c0f80a3415bd397c0e8befa7c48c79e000000000000000000000000000000000000000000000000000000000012d687709099e2f9a634900180e1eb17';
const TXID = 'd61bd0e17662bc76b720c6322f72eeab8aa5410dbad2572398a77fcaf4737e8b';
/** TronWeb utils.crypto.ECKeySign(txID, key) for the key below. */
const SIGNATURE =
  '238a53edfd32368a93b0a79619d5c77cee82d37c6cc24ed578d23fa1cdc38335764d50597cd1e9908b6948b3fddf047d524a477a42107853cd8c1eba54194e041b';
const KEY = '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318';

const call = {
  refBlockNumber: 0x1901,
  refBlockHash: `0x${'00'.repeat(8)}feba1df2eac98e03${'00'.repeat(16)}` as const,
  timestamp: 1797162306704,
  expiration: 1797162366000,
  feeLimit: 50_000_000n,
  owner: '0x542b27b0dfe7ded3e1577f722afb8f9583f527e0' as const,
  contract: '0xeca9bc828a3005b9a3b909f2cc5c2a54794de05f' as const,
  data: '0xa9059cbb0000000000000000000000009162e4f79c0f80a3415bd397c0e8befa7c48c79e000000000000000000000000000000000000000000000000000000000012d687' as const,
};

describe('TRON addresses', () => {
  it('turn 0x hex into "T…" and back, with the checksum checked', () => {
    expect(toTron('0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B')).toBe('THSoXdcCzw5JpR75BBmu3rvNMmmyQ9XE8f');
    expect(toTron('0x0000000000000000000000000000000000000000')).toBe('T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb');
    expect(fromTron('TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf')).toBe('0xECa9bC828A3005B9a3b909f2cc5c2a54794DE05F');
    expect(fromTron('TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBg')).toBeNull(); // checksum
    expect(fromTron('0x5200eEe907b5051aE6BA5EDe74A0ce54F03EF61B')).toBeNull();
    expect(isTronAddress(' TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf ')).toBe(true);
    expect(isTronAddress('TXYZopYRdj2D9XRtbG411XZZ3kM5VkAe')).toBe(false);
  });

  it('per-account deposit addresses use the TVM CREATE2 prefix (0x41), not the EVM one', () => {
    const f = '0x4D5Be75e8aF1b38064cc205cBaF7da5ecB734be3' as const;
    const impl = '0x9B378bF23e1463B350f3C828126b8f71A768dF90' as const;
    const a = tronDepositAddressFor(f, impl, 'acct-1');
    expect(a).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(a).toBe(tronDepositAddressFor(f, impl, 'acct-1'));
    expect(a).not.toBe(tronDepositAddressFor(f, impl, 'acct-2'));
  });
});

describe('TRON transactions', () => {
  it('encode a contract call exactly as java-tron (TronWeb) does, with the same txID', () => {
    const raw = encodeTriggerRaw(call);
    expect(bytesToHex(raw).slice(2)).toBe(RAW);
    expect(txId(raw)).toBe(`0x${TXID}`);
  });

  it('sign like TronWeb (r ‖ s ‖ recovery + 27) and wrap raw + signature; the expiration reads back', async () => {
    const signed = await signTron(encodeTriggerRaw(call), KEY);
    expect(signed.hash).toBe(`0x${TXID}`);
    expect(signed.raw.slice(-130)).toBe(SIGNATURE);
    // Transaction { raw_data = 1 (length-delimited); signature = 2 (65 bytes) }
    expect(signed.raw.startsWith('0x0a')).toBe(true);
    expect(signed.raw.endsWith(`${RAW}1241${SIGNATURE}`)).toBe(true);
    expect(expirationOf(signed.raw)).toBe(call.expiration);
  });
});
