// Per-game bet amount, remembered in localStorage and shared by every
// useBet(gameId) caller (GameScreen's amount control and the game itself).
import { useSyncExternalStore } from 'react';
import type { GameId } from '../../shared/catalog';
import { useAccount } from '../api/account';
import { cents, fmtMoney } from '../lib/format';
import type { BetState } from './types';
import { t } from '../lib/i18n';

const DEFAULT_BET = 1;
const mem = new Map<GameId, number>();
const listeners = new Set<() => void>();
const key = (id: GameId) => `starbox:bet:${id}`;

export function getBet(id: GameId): number {
  let v = mem.get(id);
  if (v === undefined) {
    let stored = NaN;
    try {
      stored = Number(localStorage.getItem(key(id)));
    } catch {
      /* storage unavailable */
    }
    v = Number.isFinite(stored) && stored > 0 ? cents(stored) : DEFAULT_BET;
    mem.set(id, v);
  }
  return v;
}

export function setBet(id: GameId, value: number): void {
  const v = cents(value);
  if (!Number.isFinite(v) || v <= 0 || v === mem.get(id)) return;
  mem.set(id, v);
  try {
    localStorage.setItem(key(id), String(v));
  } catch {
    /* ignore */
  }
  for (const l of [...listeners]) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function betLimits(config: { minBet: number; maxBet: number } | null): { min: number; max: number } {
  return { min: config?.minBet ?? 0.1, max: config?.maxBet ?? 1000 };
}

/** Validation message for an amount (zh-TW), or null when it can be played. */
export function betError(amount: number, min: number, max: number, balance: number | null): string | null {
  if (amount < min) return t('最少 {min} USDT', { min: fmtMoney(min) });
  if (amount > max) return t('最多 {max} USDT', { max: fmtMoney(max) });
  if (balance !== null && amount > balance + 1e-9) return t('餘額不足');
  return null;
}

export function useBet(gameId: GameId): BetState {
  const amount = useSyncExternalStore(
    subscribe,
    () => getBet(gameId),
    () => DEFAULT_BET,
  );
  const { status, account, config } = useAccount();
  const { min, max } = betLimits(config);
  const ready = status === 'ready' && !!account;
  const error = ready ? betError(amount, min, max, account!.balance) : status === 'error' ? t('目前連不上，請稍後再試') : null;
  return {
    amount,
    setAmount: (v: number) => setBet(gameId, v),
    valid: ready && !error,
    error,
  };
}
