// Auto play shared by single-step games: press and hold the main button to keep playing rounds
// on their own, let go and it carries on, tap once to stop. Requests go out one at a time and at
// least `spacing` apart (≤ 17 in any 10 s; the server allows 20). It stops by itself when a round
// can't be played (the kit's banner says why), when the app goes to the background, or when the
// game screen closes.
import { useEffect, useRef, useState } from 'react';
import { accountStore } from '../api/account';
import { t } from '../lib/i18n';
import type { GameAction } from './types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/** Wait after each round before asking for the next. */
export const AUTO_GAP = 320;
/** Keep sends at least this far apart: at most 17 in any 10 s. */
export const AUTO_SPACING = 600;

export interface AutoPlayOptions {
  /** One automatic round. Resolve true to go on, false when it could not be played (the kit
   *  already said why, e.g. out of money); a throw also stops. Games with long rounds resolve
   *  after the result is shown; games that overlap rounds (plinko) resolve once the answer is in. */
  step: () => Promise<boolean>;
  /** One normal round (used instead when 18+ isn't confirmed yet, so the usual question comes first). */
  single: () => void;
  /** A session may start now (nothing in flight, the amount is valid…). */
  ready: () => boolean;
  /** Called as a session starts, before the first step (e.g. clear the last result). */
  onStart?: () => void;
  gap?: number;
  spacing?: number;
}

export interface AutoPlay {
  /** A session is running. */
  on: boolean;
  /** Rounds played in this session. */
  count: number;
  start(): void;
  stop(): void;
  /** Read at any time (also inside async code): a session is running. */
  isOn(): boolean;
  /** The main button: `idle` with press-and-hold added, or the pulsing stop button while running. */
  action(idle: GameAction, detail?: string): GameAction;
}

export function useAutoPlay(opts: AutoPlayOptions): AutoPlay {
  const latest = useRef(opts);
  latest.current = opts;
  const [on, setOn] = useState(false);
  const [count, setCount] = useState(0);
  /** Running session (0 = off); a new number each time so an old loop can tell it was stopped. */
  const token = useRef(0);
  const seq = useRef(0);
  const alive = useRef(true);

  const stop = () => {
    if (!token.current) return;
    token.current = 0;
    if (alive.current) setOn(false);
  };
  const stopRef = useRef(stop);
  stopRef.current = stop;

  useEffect(() => {
    alive.current = true;
    const onVis = () => {
      if (document.visibilityState === 'hidden') stopRef.current();
    };
    const onHide = () => stopRef.current();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      alive.current = false;
      token.current = 0;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
    };
  }, []);

  async function loop(me: number) {
    const running = () => token.current === me && alive.current;
    let lastSend = -Infinity;
    while (running()) {
      const o = latest.current;
      const wait = (o.spacing ?? AUTO_SPACING) - (performance.now() - lastSend);
      if (wait > 0) await sleep(wait);
      if (!running()) break;
      if (document.visibilityState === 'hidden') break;
      lastSend = performance.now();
      let ok = false;
      try {
        ok = await latest.current.step();
      } catch {
        ok = false;
      }
      if (!ok) break;
      if (alive.current && token.current === me) setCount((n) => n + 1);
      if (!running()) break;
      await sleep(latest.current.gap ?? AUTO_GAP);
    }
    if (token.current === me) stopRef.current();
  }

  const start = () => {
    const o = latest.current;
    if (token.current || !o.ready()) return;
    // Not confirmed 18+ yet: ask first, the usual way, with a single round.
    if (accountStore.getSnapshot().account?.play?.adult === false) {
      o.single();
      return;
    }
    const me = ++seq.current;
    token.current = me;
    setOn(true);
    setCount(0);
    o.onStart?.();
    void loop(me);
  };

  const isOn = () => token.current !== 0;

  const action = (idle: GameAction, detail?: string): GameAction =>
    on
      ? { label: t('自動中 · 點一下停止'), detail: detail ?? t('已玩 {count} 局', { count }), onPress: stop, onLongPress: stop, active: true }
      : {
          ...idle,
          // Tell players the button also plays by itself when held.
          detail: idle.detail ? t('{detail} · 長按自動', { detail: idle.detail }) : t('按一下玩一局 · 長按自動下注'),
          onLongPress: start,
        };

  return { on, count, start, stop, isOn, action };
}

/** The line for the rules sheet. `button` is the main button's label as shown. */
export function AutoPlayRule({ button }: { button: string }) {
  return <p>{t('按住「{button}」不放，會自動一局接一局玩下去，放開後也會繼續；再點一下就停止。自動時每局只用提示條顯示結果，餘額不夠或遇到任何問題時會自動停下。', { button })}</p>;
}
