// useRound: start / act / wait / finish / reset against the server, with the
// active round resumed on mount. Errors show as a banner and are rethrown.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameId } from '../../shared/catalog';
import type { ApiError, CardDTO, RoundResponse } from '../../shared/api-types';
import { CARD_BY_ID } from '../../shared/cards';
import { actRound, getActiveRounds, sellCards, startRound, waitRound } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { accountStore, refresh as refreshAccount, useAccount } from '../api/account';
import { showBanner } from '../ui/feedback';
import { fmtMoney, fmtMult } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { getSettings } from '../lib/settings';
import { ensureAdult, explainPlayBlock } from '../lib/responsible';
import { bumpData } from '../lib/data';
import { betError, betLimits, getBet, setBet } from './bet';
import { revealCard } from './reveal';
import { resyncGameScreen } from './resync';
import type { RoundApi } from './types';
import { t } from '../lib/i18n';

function errorBanner(message: string) {
  haptic('error');
  showBanner({ title: message, tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)', duration: 3000 });
}

function isAbort(e: unknown) {
  return (e as Error)?.name === 'AbortError';
}

/** The player said no (e.g. to the 18+ question): stop quietly, like an aborted request. */
function cancelled(): Error {
  const e = new Error('cancelled');
  e.name = 'AbortError';
  return e;
}

let refreshTimer = 0;
function refreshStatsSoon() {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => void refreshAccount(), 900);
}

/** Banner used when the full reveal is skipped (quick reveal) or after auto-sell. */
function resultBanner(card: CardDTO, autoSold: boolean) {
  const def = CARD_BY_ID[card.cardId];
  const name = `${card.rarity} ${def ? t(def.name) : ''}`.trim();
  const win = card.mult > 1;
  if (card.buyback <= 0) {
    showBanner({ title: t('這局沒中'), subtitle: t('{name} · 已放進收藏', { name }), tone: 'loss', image: def?.art });
    return;
  }
  showBanner({
    title: autoSold ? t('已賣回 ＋{buyback} USDT', { buyback: fmtMoney(card.buyback) }) : t('＋{buyback} USDT', { buyback: fmtMoney(card.buyback) }),
    subtitle: autoSold ? name : t('{name} · 可在收藏賣回', { name }),
    tone: win ? 'win' : 'neutral',
    image: def?.art,
    trailing: fmtMult(card.mult),
  });
}

/** End-of-round flow shared by every game: auto-sell, reveal or banner, sounds, stats. */
export async function finishRound(r: RoundResponse<unknown>, opts?: { quick?: boolean }): Promise<void> {
  const card = r.card;
  refreshStatsSoon();
  bumpData();
  if (!card) return;
  const s = getSettings();
  let shown: CardDTO = card;
  let autoSold = false;
  if (s.autoSell && card.status === 'escrow' && card.buyback > 0) {
    try {
      const res = await sellCards({ ids: [card.id] });
      autoSold = res.sold > 0;
      if (autoSold) shown = { ...card, status: 'sold', soldAt: Date.now() };
      bumpData();
    } catch (e) {
      if (e instanceof ApiFailure) errorBanner(e.message);
    }
  }
  if (s.quickReveal || opts?.quick) {
    if (shown.mult > 1) {
      sfx(autoSold ? 'coin' : 'win');
      haptic('success');
    } else if (shown.mult >= 1) {
      sfx('push');
      haptic('light');
    } else {
      sfx('lose');
      haptic('error');
    }
    resultBanner(shown, autoSold);
    return;
  }
  await revealCard(shown, r.play, { autoSold });
  if (autoSold) resultBanner(shown, true);
}

export function useRound<V>(gameId: GameId): RoundApi<V> {
  const [round, setRoundState] = useState<RoundResponse<V> | null>(null);
  const roundRef = useRef<RoundResponse<V> | null>(null);
  const [busyCount, setBusyCount] = useState(0);
  const alive = useRef(true);
  const waits = useRef(new Set<AbortController>());
  const accountId = useAccount().account?.id;

  const setRound = useCallback((r: RoundResponse<V> | null, force = false) => {
    const cur = roundRef.current;
    if (!force && r && cur) {
      // A late answer about another round (e.g. the last crash round's wait) never replaces the one on screen,
      if (r.play.id !== cur.play.id) return;
      // and a late "still active" one never overwrites a settled round.
      if (cur.done && !r.done) return;
    }
    roundRef.current = r;
    if (alive.current) setRoundState(r);
  }, []);

  useEffect(() => {
    alive.current = true;
    const set = waits.current;
    return () => {
      alive.current = false;
      set.forEach((c) => c.abort());
      set.clear();
    };
  }, []);

  // Resume this game's unfinished round (blackjack, mines, crash…).
  useEffect(() => {
    if (!accountId) return;
    const ctl = new AbortController();
    getActiveRounds<V>(gameId, ctl.signal)
      .then((res) => {
        const active = res.rounds.find((x) => x.play.game === gameId && !x.done);
        if (active && !roundRef.current) {
          // The amount on screen is the one this round is being played for.
          setBet(gameId, active.play.amount);
          setRound(active);
        }
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [gameId, accountId, setRound]);

  const fail = useCallback(
    (e: unknown) => {
      if (isAbort(e)) return;
      if (e instanceof ApiFailure) {
        const body = e.body as ApiError | null;
        if ((e.code === 'ROUND_ACTIVE' || e.code === 'ROUND_OVER') && body?.round) {
          const r = body.round as RoundResponse<V>;
          if (e.code === 'ROUND_ACTIVE' && !r.done) setBet(gameId, r.play.amount);
          setRound(r, true);
        }
        if (explainPlayBlock(e)) return;
        errorBanner(e.code === 'ROUND_ACTIVE' ? t('這款遊戲還有一局沒結束，先把它完成') : e.message);
        if (e.code === 'ROUND_CHANGED') resyncGameScreen();
      } else if (e instanceof Error && e.message) errorBanner(e.message);
    },
    [gameId, setRound],
  );

  const tracked = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      setBusyCount((n) => n + 1);
      try {
        return await fn();
      } catch (e) {
        fail(e);
        throw e;
      } finally {
        if (alive.current) setBusyCount((n) => Math.max(0, n - 1));
      }
    },
    [fail],
  );

  const start = useCallback(
    (params: unknown) => {
      const amount = getBet(gameId);
      const snap = accountStore.getSnapshot();
      if (snap.account) {
        const { min, max } = betLimits(snap.config);
        const err = betError(amount, min, max, snap.account.balance);
        if (err) {
          errorBanner(err);
          return Promise.reject(new Error(err));
        }
      }
      return tracked(async () => {
        if (!(await ensureAdult())) throw cancelled();
        let r: RoundResponse<V>;
        try {
          r = await startRound<V>(gameId, { amount, params });
        } catch (e) {
          // The account on screen was out of date: refresh it, ask, then try once more.
          if (!(e instanceof ApiFailure && e.code === 'AGE_REQUIRED')) throw e;
          await refreshAccount();
          if (!(await ensureAdult())) throw cancelled();
          r = await startRound<V>(gameId, { amount, params });
        }
        setRound(r, true);
        return r;
      });
    },
    [gameId, tracked, setRound],
  );

  const act = useCallback(
    (action: unknown) => {
      const cur = roundRef.current;
      if (!cur) return Promise.reject(new Error(t('目前沒有進行中的局')));
      // Not blocked by an in-flight wait(): crash cash-outs must go out immediately.
      return tracked(async () => {
        const r = await actRound<V>(cur.play.id, action, cur.play.steps);
        setRound(r);
        return r;
      });
    },
    [tracked, setRound],
  );

  const wait = useCallback(async () => {
    const cur = roundRef.current;
    if (!cur) throw new Error(t('目前沒有進行中的局'));
    const id = cur.play.id;
    // Long-poll until settled; not counted as busy.
    for (;;) {
      const latest = roundRef.current;
      if (latest && latest.play.id === id && latest.done) return latest;
      const ctl = new AbortController();
      waits.current.add(ctl);
      try {
        const r = await waitRound<V>(id, ctl.signal);
        if (r.done) {
          setRound(r);
          return roundRef.current && roundRef.current.play.id === id && roundRef.current.done ? roundRef.current : r;
        }
        setRound(r);
        if (!alive.current) return r;
      } catch (e) {
        if (!isAbort(e)) fail(e);
        throw e;
      } finally {
        waits.current.delete(ctl);
      }
    }
  }, [setRound, fail]);

  const finish = useCallback(
    async (r: RoundResponse<V>, opts?: { quick?: boolean }) => {
      setRound(r);
      await finishRound(r as RoundResponse<unknown>, opts);
    },
    [setRound],
  );

  const reset = useCallback(() => {
    roundRef.current = null;
    if (alive.current) setRoundState(null);
  }, []);

  return useMemo(() => ({ round, busy: busyCount > 0, start, act, wait, finish, reset }), [round, busyCount, start, act, wait, finish, reset]);
}
