// Small helpers shared by the wheel and machine game screens.
import { useEffect, useRef } from 'react';

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

/** false after unmount — guard async animation chains with it. */
export function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

/** UI-only randomness (decorative symbols, quick picks). Never decides a result. */
export function uiRandom(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 4294967296;
}

export function uiRandomInt(n: number): number {
  return Math.floor(uiRandom() * n);
}
