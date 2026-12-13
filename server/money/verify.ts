// Before money moves on a network, check that its settings describe the chain we are really talking
// to: the node answers with the configured chain id, every token has the configured decimals (USDT is
// 18 on BNB Smart Chain but 6 on most other networks — a copied entry would credit a tiny transfer as
// a fortune), and the deposit factory computes the same per-account addresses as
// shared/deposit-address.ts (otherwise deposits would be credited to addresses nobody can sweep).
// Checked at most once per MoneyCtx (one cron run of one network, or one API request); a failed check
// stops crediting and new payouts on that network until the settings are fixed.
import { depositAddressFor, depositSalt } from '../../shared/deposit-address';
import type { MoneyCtx } from './deposits';

const checked = new WeakMap<MoneyCtx, Promise<void>>();

async function check(m: MoneyCtx): Promise<void> {
  const s = m.settings;
  const id = await m.chain.chainId();
  if (id !== s.chainId) throw new Error(`network check: the node is chain ${id}, not ${s.chainId}`);
  for (const t of s.tokens) {
    const decimals = await m.chain.tokenDecimals(t.address);
    if (decimals !== t.decimals) throw new Error(`network check: ${t.symbol} on ${s.chainId} has ${decimals} decimals, settings say ${t.decimals}`);
  }
  if (s.depositFactory && s.depositForwarder) {
    const probe = 'network-check';
    const onChain = await m.chain.factoryAddressOf(s.depositFactory, depositSalt(probe));
    if (onChain.toLowerCase() !== depositAddressFor(s.depositFactory, s.depositForwarder, probe).toLowerCase()) {
      throw new Error(`network check: the deposit factory on ${s.chainId} doesn't match DEPOSIT_FORWARDER`);
    }
  }
}

/** Throws when the network's settings don't match the chain (see above). */
export function verifyNetwork(m: MoneyCtx): Promise<void> {
  let p = checked.get(m);
  if (!p) {
    p = check(m);
    checked.set(m, p);
  }
  return p;
}
