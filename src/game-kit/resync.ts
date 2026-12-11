// Rebuilding the open game screen from the server (kept tiny: the app shell imports it).
import { useSyncExternalStore } from 'react';

let resyncVersion = 0;
const resyncListeners = new Set<() => void>();

/** Rebuild the open game screen from the server: its round moved on somewhere else (an answer
 *  that never arrived, another tab), so what is on screen can't be trusted any more. */
export function resyncGameScreen(): void {
  resyncVersion++;
  resyncListeners.forEach((l) => l());
}

/** Key for the game screen; changes when resyncGameScreen() is called. */
export function useGameScreenKey(): number {
  return useSyncExternalStore(
    (l) => {
      resyncListeners.add(l);
      return () => resyncListeners.delete(l);
    },
    () => resyncVersion,
    () => resyncVersion,
  );
}
