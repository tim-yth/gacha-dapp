// Operator view of the money (GET /api/admin/money): what needs a decision, what is
// being paid, deposits nobody could be credited for, and the wallets' balances on every network.
import { formatUnits, getAddress, isAddress } from 'viem';
import type { AdminChain, AdminMoneyNetwork, AdminMoneyResponse, AdminUnmatchedDeposit, AdminWithdrawalRow } from '../../shared/admin-types';
import { usdt } from '../util';
import type { ChainClient } from './chain';
import type { MoneySettings } from './config';
import { MONEY_CHAINS, networkSettings } from './config';
import type { MoneyCtx } from './deposits';
import type { WithdrawalRow } from './withdrawals';

/** A balance read gives up after this long, so one slow network can't hold up a page or a message. */
export const CHAIN_READ_MS = 6_000;

function adminWithdrawal(w: WithdrawalRow): AdminWithdrawalRow {
  return {
    id: w.id,
    accountId: w.account_id,
    chainId: w.chain_id,
    token: w.token,
    amount: usdt(w.amount_cents),
    toAddress: w.to_address,
    status: w.status,
    reason: w.reason,
    txHash: w.tx_hash,
    createdAt: w.created_at,
  };
}

export function adminChain(s: MoneySettings): AdminChain {
  return { id: s.chainId, name: s.chainName, shortName: s.shortName, explorer: s.explorer, nativeSymbol: s.nativeSymbol, testnet: s.testTokens };
}

/** A network by chain id: one that is set up, else one money can run on (a row from a network that was
 *  taken out again still links to the right explorer); null when unknown. */
export function knownChain(main: MoneySettings | null, chainId: number): AdminChain | null {
  const s = main && networkSettings(main, chainId);
  if (s) return adminChain(s);
  const c = MONEY_CHAINS[chainId];
  return c ? { id: chainId, name: c.name, shortName: c.shortName, explorer: c.explorer, nativeSymbol: c.native, testnet: c.testnet } : null;
}

/** The network's own coin (BNB, POL, ETH) and every money token held by `owner` (formatUnits strings); `error` when the chain can't be read. */
export async function balances(m: MoneyCtx, owner: `0x${string}`): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    out[m.settings.nativeSymbol] = formatUnits(await m.chain.nativeBalance(owner), 18);
    for (const t of m.settings.tokens) out[t.symbol] = formatUnits(await m.chain.tokenBalance(t.address, owner), t.decimals);
  } catch (e) {
    out.error = e instanceof Error ? e.message.slice(0, 160) : 'unavailable';
  }
  return out;
}

/** balances(), or `{ error: 'timeout' }` after `ms`. */
export async function balancesWithin(m: MoneyCtx, owner: `0x${string}`, ms = CHAIN_READ_MS): Promise<Record<string, string>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      balances(m, owner),
      new Promise<Record<string, string>>((resolve) => (timer = setTimeout(() => resolve({ error: 'timeout' }), ms))),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The same context on another network (`chainFor` builds that network's chain client). */
export function onNetworkOf(m: MoneyCtx, s: MoneySettings, chainFor: (s: MoneySettings) => ChainClient): MoneyCtx {
  return s.chainId === m.settings.chainId ? m : { ...m, settings: s, chain: chainFor(s) };
}

/** Deposit and withdrawal wallet balances on one network. */
async function networkWallets(m: MoneyCtx, s: MoneySettings, hot: `0x${string}` | null, chainFor: (s: MoneySettings) => ChainClient): Promise<AdminMoneyNetwork> {
  let n: MoneyCtx | null = null;
  try {
    n = onNetworkOf(m, s, chainFor);
  } catch (e) {
    console.error('[money] chain', s.chainId, e instanceof Error ? e.message : e);
  }
  const read = (owner: `0x${string}`) => (n ? balancesWithin(n, owner) : Promise.resolve({ error: 'unavailable' }));
  const [deposit, hotBalances] = await Promise.all([read(s.depositAddress), hot ? read(hot) : null]);
  return {
    chain: adminChain(s),
    wallets: {
      deposit: { address: s.depositAddress, balances: deposit },
      hot: hot && hotBalances ? { address: hot, balances: hotBalances } : null,
    },
  };
}

/** `m` is the main network's context; `chainFor` builds the other networks' chain clients (deps.chain). */
export async function moneyReport(m: MoneyCtx, hotAddress: string | undefined, chainFor: (s: MoneySettings) => ChainClient): Promise<AdminMoneyResponse> {
  const db = m.db;
  const hot = hotAddress && isAddress(hotAddress.trim()) ? getAddress(hotAddress.trim()) : null;
  const [[waiting, inflight, recent, unmatched, totals], networks] = await Promise.all([
    db.batch([
      db.prepare(`SELECT * FROM withdrawals WHERE status IN ('review', 'queued') ORDER BY created_at LIMIT 100`),
      db.prepare(`SELECT * FROM withdrawals WHERE status IN ('signed', 'sent') ORDER BY chain_id, nonce`),
      db.prepare(`SELECT * FROM withdrawals WHERE status IN ('done', 'failed', 'rejected', 'cancelled') ORDER BY updated_at DESC LIMIT 30`),
      db.prepare(
        `SELECT id, chain_id, token, from_address, tx_hash, amount_cents, created_at FROM deposits WHERE status = 'unmatched' ORDER BY created_at DESC LIMIT 50`,
      ),
      db.prepare(
        `SELECT
           (SELECT COALESCE(SUM(amount_cents), 0) FROM deposits WHERE status = 'credited') AS deposited,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE status = 'done') AS withdrawn,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM withdrawals WHERE status IN ('review', 'queued', 'signed', 'sent')) AS owed,
           (SELECT COALESCE(SUM(balance_cents), 0) FROM accounts WHERE kind IN ('wallet', 'google')) AS walletBalances`,
      ),
    ]),
    Promise.all(m.settings.networks.map((s) => networkWallets(m, s, hot, chainFor))),
  ]);
  const t = totals.results[0] as { deposited: number; withdrawn: number; owed: number; walletBalances: number };
  const main = networks.find((n) => n.chain.id === m.settings.chainId) ?? networks[0];
  return {
    ok: true as const,
    chain: main.chain,
    totals: {
      /** Credited deposits, paid withdrawals, withdrawals not paid yet, and what wallet and Google accounts hold now (USDT). */
      deposited: usdt(t.deposited),
      withdrawn: usdt(t.withdrawn),
      owed: usdt(t.owed),
      walletBalances: usdt(t.walletBalances),
    },
    wallets: main.wallets,
    networks,
    waiting: (waiting.results as WithdrawalRow[]).map(adminWithdrawal),
    inflight: (inflight.results as WithdrawalRow[]).map(adminWithdrawal),
    recent: (recent.results as WithdrawalRow[]).map(adminWithdrawal),
    unmatchedDeposits: (
      unmatched.results as { id: string; chain_id: number; token: string; from_address: string; tx_hash: string; amount_cents: number; created_at: number }[]
    ).map(
      (d): AdminUnmatchedDeposit => ({
        id: d.id,
        chainId: d.chain_id,
        token: d.token,
        from: d.from_address,
        txHash: d.tx_hash,
        amount: usdt(d.amount_cents),
        createdAt: d.created_at,
      }),
    ),
  };
}
