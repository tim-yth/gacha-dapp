// Row → DTO mapping (money: cents → USDT numbers with 2 decimals).
import type { AccountDTO, CardDTO, PlayDTO, RoundResponse } from '../shared/api-types';
import type { AccountRow, CardRow, PlayRow } from './db';
import type { Lang } from './i18n';
import { DEFAULT_LANG, displayName } from './i18n';
import { parseJson, usdt } from './util';

export function playDto(row: PlayRow): PlayDTO {
  const settled = row.status === 'settled';
  return {
    id: row.id,
    game: row.game,
    amount: usdt(row.amount_cents),
    stake: usdt(row.stake_cents),
    params: parseJson(row.params_json, null),
    status: row.status,
    steps: row.steps,
    mult: settled ? (row.mult ?? 0) : null,
    payout: settled ? usdt(row.payout_cents ?? 0) : null,
    summary: settled ? row.summary : null,
    createdAt: row.started_at,
    settledAt: row.settled_at,
    fairness: {
      serverSeedHash: row.server_seed_hash,
      clientSeed: row.client_seed,
      nonce: row.nonce,
      serverSeed: row.revealed_seed ?? null,
    },
  };
}

/** Escrow cards past their window are sold back automatically (server/cards.ts); until that lands they read as sold. */
export function cardDto(row: CardRow, now: number): CardDTO {
  const ended = row.status === 'escrow' && row.expires_at !== null && row.expires_at <= now;
  return {
    id: row.id,
    cardId: row.card_id,
    rarity: row.rarity,
    buyback: usdt(row.buyback_cents),
    status: ended ? 'sold' : row.status,
    obtainedAt: row.obtained_at,
    expiresAt: row.expires_at,
    soldAt: ended ? row.expires_at : row.sold_at,
    playId: row.play_id,
    game: row.game,
    stake: usdt(row.stake_cents),
    mult: row.mult,
  };
}

export function accountDto(
  row: AccountRow, pending: { cents: number; count: number }, play: AccountDTO['play'], now: number, lang: Lang = DEFAULT_LANG,
): AccountDTO {
  return {
    id: row.id,
    kind: row.kind,
    address: row.address,
    email: row.kind === 'google' ? (row.email ?? null) : null,
    displayName: displayName(lang, row.display_name),
    balance: usdt(row.balance_cents),
    stats: {
      wagered: usdt(row.wagered_cents),
      returned: usdt(row.returned_cents),
      net: usdt(row.returned_cents - row.wagered_cents),
      plays: row.plays,
      wins: row.wins,
      pending: usdt(pending.cents),
      pendingCount: pending.count,
    },
    faucetNextAt: row.faucet_next_at !== null && row.faucet_next_at > now ? row.faucet_next_at : null,
    createdAt: row.created_at,
    play,
  };
}

export function roundDto(play: PlayRow, card: CardRow | null, balanceCents: number, now: number): RoundResponse {
  return {
    ok: true,
    play: playDto(play),
    view: parseJson(play.view_json, null),
    done: play.status === 'settled',
    card: card ? cardDto(card, now) : null,
    balance: usdt(balanceCents),
    serverNow: now,
  };
}
