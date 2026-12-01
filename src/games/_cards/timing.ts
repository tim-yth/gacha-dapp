// Small timing helpers for dealing sequences.
import { useEffect, useRef } from 'react';
import { fullMotionNow } from '../../lib/motion';

/** Delay between dealing steps: full length with full motion, short otherwise (ms). */
export function pace(ms: number): number {
  return fullMotionNow() ? ms : Math.min(ms, 90);
}

/** Promise that resolves after `pace(ms)`. */
export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, pace(ms)));
}

/** Ref that is false once the component unmounts (stop long sequences). */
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
