// Per-account deposit addresses and the withdrawal address book.
//
// Deposit address: every account that may use money gets its own address on each network
// (shared/deposit-address.ts), assigned the first time it is needed and stored in
// deposit_addresses, so money sent there from anywhere — another wallet, an exchange — is
// credited to that account (deposits.ts). Only where the network has a deposit factory and forwarder.
// With the factory deployed at the same address everywhere, the address is the same on every EVM network.
//
// Withdrawal addresses: a wallet account can always withdraw to its own wallet. Any other
// address (and every address of a Google account) has to be saved first, per network (an
// exchange's deposit address on one network may not take money on another), and can be used
// only after WITHDRAW_ADDRESS_DELAY_MINUTES — so someone who got hold of a session can't add
// their own address and take the money right away. The owner is told in Telegram (notify/jobs.ts).
import { getAddress, isAddress } from 'viem';
import type { WithdrawAddressDTO } from '../../shared/api-types';
import { depositAddressFor, depositSalt } from '../../shared/deposit-address';
import { fail } from '../errors';
import type { MoneyAccount } from './config';
import type { MoneyCtx } from './deposits';
import { initPersonalCursors } from './deposits';
import { verifyNetwork } from './verify';

/** How long assigning an address waits for the scan cursors before answering anyway. */
const CURSOR_WAIT_MS = 3_000;

/** Saved withdrawal addresses per account (the own wallet doesn't count). */
export const MAX_WITHDRAW_ADDRESSES = 10;
const MAX_LABEL = 40;

export interface WithdrawAddressRow {
  account_id: string;
  chain_id: number;
  address: `0x${string}`;
  label: string | null;
  created_at: number;
  active_at: number;
  removed_at: number | null;
}

export type AccountRef = MoneyAccount & { id: string; created_at?: number };

/** Personal deposit addresses are on (both contract addresses configured). */
export function personalAddressesOn(m: MoneyCtx): boolean {
  return !!(m.settings.depositFactory && m.settings.depositForwarder);
}

/** The account's deposit address on this chain, assigned (and stored) on first use. null when personal addresses are off. */
export async function ensureDepositAddress(m: MoneyCtx, accountId: string): Promise<`0x${string}` | null> {
  const s = m.settings;
  const stored = await m.db
    .prepare(`SELECT address FROM deposit_addresses WHERE account_id = ? AND chain_id = ?`)
    .bind(accountId, s.chainId)
    .first<{ address: `0x${string}` }>();
  // An address already given out stays the account's (money may be on its way there).
  if (stored) return stored.address;
  if (!s.depositFactory || !s.depositForwarder) return null;
  const address = depositAddressFor(s.depositFactory, s.depositForwarder, accountId);
  const r = await m.db
    .prepare(`INSERT OR IGNORE INTO deposit_addresses (account_id, chain_id, address, salt, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(accountId, s.chainId, address, depositSalt(accountId), m.now())
    .run();
  // The scan must already be watching when the first money is sent; a slow node or a chain hiccup here
  // is fixed by the cron (its cursor starts at the shared scan's), so the page doesn't wait long for it.
  if (r.meta.changes === 1) {
    const start = initPersonalCursors(m).catch((e) => console.error('[money] personal cursors', e));
    await Promise.race([start, new Promise((resolve) => setTimeout(resolve, CURSOR_WAIT_MS))]);
  }
  return address;
}

/** Accounts that have a deposit address on another network but not yet on this one get it here too
 *  (cron, before scanning), so money sent on this network to an address the player saw elsewhere is
 *  found from the first block — the address is the same on every network with the same contracts.
 *  Returns how many were added. */
export async function assignMissingAddresses(m: MoneyCtx, limit = 500): Promise<number> {
  const s = m.settings;
  if (!s.depositFactory || !s.depositForwarder) return 0;
  // Not while the factory doesn't compute the addresses we expect (verify.ts).
  await verifyNetwork(m);
  const { results } = await m.db
    .prepare(
      `SELECT DISTINCT d.account_id FROM deposit_addresses d
       WHERE d.chain_id <> ? AND NOT EXISTS (SELECT 1 FROM deposit_addresses e WHERE e.account_id = d.account_id AND e.chain_id = ?)
       LIMIT ?`,
    )
    .bind(s.chainId, s.chainId, limit)
    .all<{ account_id: string }>();
  if (results.length === 0) return 0;
  const now = m.now();
  const inserts = results.map(({ account_id }) =>
    m.db
      .prepare(`INSERT OR IGNORE INTO deposit_addresses (account_id, chain_id, address, salt, created_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(account_id, s.chainId, depositAddressFor(s.depositFactory!, s.depositForwarder!, account_id), depositSalt(account_id), now),
  );
  for (let i = 0; i < inserts.length; i += 50) await m.db.batch(inserts.slice(i, i + 50));
  await initPersonalCursors(m);
  return results.length;
}

/** Is this one of our own addresses on any network (shared deposit address, any personal deposit
 *  address, the hot wallet, a token or deposit contract)? Money must never be withdrawn to these:
 *  EVM addresses are the same on every network, so one on another network counts too. */
export async function isOwnAddress(m: MoneyCtx, address: `0x${string}`, hotAddress?: string | null): Promise<boolean> {
  const a = address.toLowerCase();
  const ours = [hotAddress, m.chain.hotAddress()];
  for (const s of m.settings.networks) ours.push(s.depositAddress, s.depositFactory, s.depositForwarder, ...s.tokens.map((t) => t.address));
  if (ours.some((x) => x && x.toLowerCase() === a)) return true;
  return !!(await m.db.prepare(`SELECT 1 AS x FROM deposit_addresses WHERE address = ? LIMIT 1`).bind(getAddress(address)).first());
}

/** A player-typed address on this network, checksummed (400 when it isn't one). */
export function parseAddress(m: MoneyCtx, raw: unknown): `0x${string}` {
  const a = typeof raw === 'string' ? raw.trim() : '';
  if (!isAddress(a) || /^0x0{40}$/i.test(a)) fail(400, 'BAD_INPUT', '地址格式不正確，請確認是 0x 開頭的 {chain} 地址。', undefined, { chain: m.settings.shortName });
  return getAddress(a);
}

function parseLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const label = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_LABEL);
  return label || null;
}

function dto(r: WithdrawAddressRow): WithdrawAddressDTO {
  return { address: r.address, label: r.label, createdAt: r.created_at, activeAt: r.active_at, own: false };
}

/** The address book: a wallet account's own wallet first (usable at once), then saved ones, newest first. */
export async function listWithdrawAddresses(m: MoneyCtx, account: AccountRef): Promise<WithdrawAddressDTO[]> {
  const { results } = await m.db
    .prepare(`SELECT * FROM withdraw_addresses WHERE account_id = ? AND chain_id = ? AND removed_at IS NULL ORDER BY created_at DESC`)
    .bind(account.id, m.settings.chainId)
    .all<WithdrawAddressRow>();
  const own: WithdrawAddressDTO[] =
    account.kind === 'wallet' && account.address
      ? [{ address: getAddress(account.address), label: null, createdAt: account.created_at ?? 0, activeAt: 0, own: true }]
      : [];
  return [...own, ...results.map(dto)];
}

function isOwnWallet(account: AccountRef, address: string): boolean {
  return account.kind === 'wallet' && !!account.address && account.address.toLowerCase() === address.toLowerCase();
}

/** Save a withdrawal address. Usable after the delay; saving one that is already in the book changes nothing.
 *  Returns the address when it was newly added (for the audit log). */
export async function addWithdrawAddress(
  m: MoneyCtx, account: AccountRef, rawAddress: unknown, rawLabel: unknown, hotAddress?: string | null,
): Promise<`0x${string}` | null> {
  const s = m.settings;
  const address = parseAddress(m, rawAddress);
  if (isOwnWallet(account, address)) fail(400, 'BAD_INPUT', '這是你登入的錢包，不用另外新增，可以直接提領。');
  if (await isOwnAddress(m, address, hotAddress)) fail(400, 'BAD_INPUT', '這是 Voxa Bet 自己的地址，不能用來提領。');
  const existing = await m.db
    .prepare(`SELECT * FROM withdraw_addresses WHERE account_id = ? AND chain_id = ? AND address = ?`)
    .bind(account.id, s.chainId, address)
    .first<WithdrawAddressRow>();
  if (existing && existing.removed_at === null) return null;
  const now = m.now();
  const label = parseLabel(rawLabel);
  // The count check and the insert in one statement, so two requests at once can't pass 10.
  const r = await m.db
    .prepare(
      `INSERT INTO withdraw_addresses (account_id, chain_id, address, label, created_at, active_at, removed_at, notified_at)
       SELECT ?, ?, ?, ?, ?, ?, NULL, NULL
       WHERE (SELECT COUNT(*) FROM withdraw_addresses WHERE account_id = ? AND chain_id = ? AND removed_at IS NULL) < ?
       ON CONFLICT (account_id, chain_id, address) DO UPDATE SET label = excluded.label, created_at = excluded.created_at,
         active_at = excluded.active_at, removed_at = NULL, notified_at = NULL WHERE withdraw_addresses.removed_at IS NOT NULL`,
    )
    .bind(account.id, s.chainId, address, label, now, now + s.withdrawAddressDelayMs, account.id, s.chainId, MAX_WITHDRAW_ADDRESSES)
    .run();
  if (r.meta.changes !== 1) {
    const again = await m.db
      .prepare(`SELECT removed_at FROM withdraw_addresses WHERE account_id = ? AND chain_id = ? AND address = ?`)
      .bind(account.id, s.chainId, address)
      .first<{ removed_at: number | null }>();
    if (again && again.removed_at === null) return null; // added by a request at the same time
    fail(400, 'LIMIT', '最多只能存 {max} 個提領地址，請先移除不用的。', undefined, { max: MAX_WITHDRAW_ADDRESSES });
  }
  return address;
}

export async function removeWithdrawAddress(m: MoneyCtx, account: AccountRef, rawAddress: unknown): Promise<`0x${string}`> {
  const address = parseAddress(m, rawAddress);
  if (isOwnWallet(account, address)) fail(400, 'BAD_INPUT', '你登入的錢包不能移除。');
  const r = await m.db
    .prepare(`UPDATE withdraw_addresses SET removed_at = ? WHERE account_id = ? AND chain_id = ? AND address = ? AND removed_at IS NULL`)
    .bind(m.now(), account.id, m.settings.chainId, address)
    .run();
  if (r.meta.changes !== 1) fail(404, 'NOT_FOUND', '找不到這個提領地址。');
  return address;
}

/** Where a withdrawal goes: the given address (own wallet, or a saved one that is usable now), or
 *  by default a wallet account's own wallet. Fails with a message the player can act on. */
export async function withdrawTarget(m: MoneyCtx, account: AccountRef, raw: unknown, hotAddress?: string | null): Promise<`0x${string}`> {
  if (raw === undefined || raw === null || raw === '') {
    if (account.kind === 'wallet' && account.address) return getAddress(account.address);
    fail(400, 'BAD_INPUT', '請選擇要提領到哪個地址。');
  }
  const address = parseAddress(m, raw);
  if (isOwnWallet(account, address)) return address;
  const saved = await m.db
    .prepare(`SELECT * FROM withdraw_addresses WHERE account_id = ? AND chain_id = ? AND address = ? AND removed_at IS NULL`)
    .bind(account.id, m.settings.chainId, address)
    .first<WithdrawAddressRow>();
  if (!saved) fail(400, 'BAD_INPUT', '這個地址不在你的提領地址裡，請先新增。');
  const wait = saved.active_at - m.now();
  if (wait > 0) fail(400, 'LIMIT', '這個新地址還要等 {minutes} 分鐘才能使用。', undefined, { minutes: Math.ceil(wait / 60_000) });
  // Checked again in case the settings changed since it was saved.
  if (await isOwnAddress(m, address, hotAddress)) fail(400, 'BAD_INPUT', '這是 Voxa Bet 自己的地址，不能用來提領。');
  return address;
}
