// D1 row types, shared SQL fragments and batch helpers.
import type { GameId } from '../shared/catalog';
import type { Rarity } from '../shared/cards';
import type { CardStatus } from '../shared/api-types';
import { newId } from './util';

export interface AccountRow {
  id: string;
  kind: 'guest' | 'wallet' | 'google';
  address: string | null;
  /** Google accounts (migration 0010). */
  google_sub?: string | null;
  email?: string | null;
  display_name: string;
  balance_cents: number;
  wagered_cents: number;
  returned_cents: number;
  plays: number;
  wins: number;
  faucet_next_at: number | null;
  country: string | null;
  created_at: number;
}

export interface SeedRow {
  id: string;
  account_id: string;
  server_seed: string;
  server_seed_hash: string;
  client_seed: string;
  nonce: number;
  status: 'active' | 'revealed';
  created_at: number;
  revealed_at: number | null;
}

/** Client-facing columns of a play joined with its seed pair (never the secret state or an unrevealed seed). */
export interface PlayRow {
  id: string;
  account_id: string;
  game: GameId;
  amount_cents: number;
  stake_units: number;
  stake_cents: number;
  params_json: string;
  view_json: string;
  actions_json: string;
  status: 'active' | 'settled';
  payout_cents: number | null;
  mult: number | null;
  summary: string | null;
  seed_id: string;
  client_seed: string;
  nonce: number;
  started_at: number;
  settled_at: number | null;
  /** Player actions applied so far. */
  steps: number;
  server_seed_hash: string;
  revealed_seed: string | null;
}

/** Everything needed to advance a round (server only). */
export interface PlayStateRow extends PlayRow {
  state_json: string;
  rng_cursor: number;
  ends_at: number | null;
  server_seed: string;
}

export interface CardRow {
  id: string;
  account_id: string;
  play_id: string;
  card_id: string;
  rarity: Rarity;
  game: GameId;
  stake_cents: number;
  mult: number;
  buyback_cents: number;
  status: CardStatus;
  obtained_at: number;
  expires_at: number | null;
  sold_at: number | null;
}

export const PLAY_SELECT = `SELECT p.id, p.account_id, p.game, p.amount_cents, p.stake_units, p.stake_cents, p.params_json,
  p.view_json, p.actions_json, p.status, p.payout_cents, p.mult, p.summary, p.seed_id, p.client_seed, p.nonce,
  p.started_at, p.settled_at, p.steps, s.server_seed_hash, CASE WHEN s.status = 'revealed' THEN s.server_seed END AS revealed_seed
  FROM plays p JOIN seeds s ON s.id = p.seed_id`;

export const PLAY_STATE_SELECT = `SELECT p.id, p.account_id, p.game, p.amount_cents, p.stake_units, p.stake_cents, p.params_json,
  p.view_json, p.actions_json, p.status, p.payout_cents, p.mult, p.summary, p.seed_id, p.client_seed, p.nonce,
  p.started_at, p.settled_at, s.server_seed_hash, CASE WHEN s.status = 'revealed' THEN s.server_seed END AS revealed_seed,
  p.state_json, p.rng_cursor, p.steps, p.ends_at, s.server_seed
  FROM plays p JOIN seeds s ON s.id = p.seed_id`;

export const CARD_COLS = `id, account_id, play_id, card_id, rarity, game, stake_cents, mult, buyback_cents, status, obtained_at, expires_at, sold_at`;

/** Why a D1 batch was rolled back. */
export type BatchFailure = 'guard' | 'funds' | 'round_active' | 'seed_nonce' | 'other';

export function batchFailure(e: unknown): BatchFailure {
  const parts: string[] = [];
  for (let x: unknown = e, i = 0; x && i < 4; x = (x as { cause?: unknown }).cause, i++) {
    parts.push(x instanceof Error ? x.message : String(x));
  }
  const msg = parts.join(' | ');
  if (msg.includes('batch_guard_tripped')) return 'guard';
  if (msg.includes('balance_nonneg')) return 'funds';
  if (msg.includes('plays.account_id, plays.game')) return 'round_active';
  if (msg.includes('plays.seed_id, plays.nonce')) return 'seed_nonce';
  return 'other';
}

/** Batch statement that rolls the batch back when `condition` (SQL) is true. */
export function abortIf(db: D1Database, condition: string, ...binds: unknown[]): D1PreparedStatement {
  return db.prepare(`INSERT INTO batch_guard (tripped) SELECT 1 WHERE ${condition}`).bind(...binds);
}

/** Ledger row for a balance change made earlier in the same batch (balance_after read from the account). */
export function ledgerInsert(
  db: D1Database, accountId: string, kind: 'grant' | 'faucet' | 'bet' | 'buyback' | 'adjust' | 'deposit' | 'withdraw' | 'withdraw_refund',
  amountCents: number, ref: string | null, now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO ledger (id, account_id, kind, amount_cents, balance_after_cents, ref, created_at)
       SELECT ?, id, ?, ?, balance_cents, ?, ? FROM accounts WHERE id = ?`,
    )
    .bind(newId(now), kind, amountCents, ref, now, accountId);
}
