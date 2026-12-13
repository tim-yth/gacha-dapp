// Per-game bet amount for the current visit, shared by every useBet(gameId) caller (GameScreen's
// amount control and the game itself). Every visit starts at 1.00; the amount the player picks
// holds while the game stays open, and opening the game again starts over at 1.00.
import { useState, useSyncExternalStore } from 'react';
import type { GameId } from '../../shared/catalog';
import { useAccount } from '../api/account';
import { cents, fmtMoney } from '../lib/format';
import { payoutCents } from '../../shared/engine';
import type { BetState } from './types';
import { t } from '../lib/i18n';
import { currentEntry } from '../app/nav';

const DEFAULT_BET = 1;
const mem = new Map<GameId, number>();
const listeners = new Set<() => void>();
/** The navigation entry (screen) each game was last opened in. */
const visits = new Map<GameId, string>();

// Older versions remembered amounts across visits; clear what they left behind.
try {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith('starbox:bet:')) localStorage.removeItem(k);
  }
} catch {
  /* storage unavailable */
}

function notify(): void {
  for (const l of [...listeners]) l();
}

export function getBet(id: GameId): number {
  return mem.get(id) ?? DEFAULT_BET;
}

export function setBet(id: GameId, value: number): void {
  const v = cents(value);
  if (!Number.isFinite(v) || v <= 0 || v === getBet(id)) return;
  mem.set(id, v);
  notify();
}

/** Back to 1.00 when the game is opened as a new screen. A screen rebuilt in place
 *  (resyncGameScreen, dev double render) keeps its navigation entry and the amount. */
function enterGame(id: GameId): void {
  const key = currentEntry().key;
  if (visits.get(id) === key) return;
  visits.set(id, key);
  mem.delete(id);
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export interface BetLimits {
  min: number;
  max: number;
  /** max is lowered by the single-round payout cap (a high target / multiplier). */
  capped: boolean;
}

/** Amount range; with `maxPayoutMult` (the highest multiplier these settings can pay) the largest
 *  amount whose payout still fits the single-round cap, same rule as the server. */
export function betLimits(config: { minBet: number; maxBet: number; maxPayout?: number } | null, maxPayoutMult?: number): BetLimits {
  const min = config?.minBet ?? 0.1;
  const max = config?.maxBet ?? 1000;
  if (!config?.maxPayout || !maxPayoutMult || !(maxPayoutMult > 0)) return { min, max, capped: false };
  const cap = Math.round(config.maxPayout * 100);
  let c = Math.floor(cap / maxPayoutMult);
  while (c > 0 && payoutCents(c, maxPayoutMult) > cap) c--;
  return c / 100 < max ? { min, max: c / 100, capped: true } : { min, max, capped: false };
}

/** Validation message for an amount (zh-TW), or null when it can be played. */
export function betError(amount: number, min: number, max: number, balance: number | null, capped = false): string | null {
  if (capped && max < min) return t('目標太高了，請調低倍率');
  if (amount < min) return t('最少 {min} USDT', { min: fmtMoney(min) });
  if (amount > max) return capped ? t('這個倍率最多可下 {max} USDT', { max: fmtMoney(max) }) : t('最多 {max} USDT', { max: fmtMoney(max) });
  if (balance !== null && amount > balance + 1e-9) return t('餘額不足');
  return null;
}

/** `maxPayoutMult`: games where the player picks the multiplier (limbo) pass it, so the amount
 *  stays within the single-round payout cap. */
export function useBet(gameId: GameId, maxPayoutMult?: number): BetState {
  // Runs on the first render of each screen, before the amount is read (the game renders before
  // its GameScreen, so both see the same visit).
  useState(() => enterGame(gameId));
  const amount = useSyncExternalStore(
    subscribe,
    () => getBet(gameId),
    () => DEFAULT_BET,
  );
  const { status, account, config } = useAccount();
  const { min, max, capped } = betLimits(config, maxPayoutMult);
  const ready = status === 'ready' && !!account;
  const error = ready ? betError(amount, min, max, account!.balance, capped) : status === 'error' ? t('目前連不上，請稍後再試') : null;
  return {
    amount,
    setAmount: (v: number) => setBet(gameId, v),
    valid: ready && !error,
    error,
  };
}
