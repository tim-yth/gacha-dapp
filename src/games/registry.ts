// Lazy game screens, one chunk per game. Do not edit per game — replace the game's own folder.
import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import type { GameId } from '../../shared/catalog';

export const GAME_SCREENS: Record<GameId, LazyExoticComponent<ComponentType>> = {
  blackjack: lazy(() => import('./blackjack')),
  crash: lazy(() => import('./crash')),
  dice: lazy(() => import('./dice')),
  mines: lazy(() => import('./mines')),
  plinko: lazy(() => import('./plinko')),
  flip: lazy(() => import('./flip')),
  limbo: lazy(() => import('./limbo')),
  slide: lazy(() => import('./slide')),
  pump: lazy(() => import('./pump')),
  hilo: lazy(() => import('./hilo')),
  chicken: lazy(() => import('./chicken')),
  tower: lazy(() => import('./tower')),
  rps: lazy(() => import('./rps')),
  bars: lazy(() => import('./bars')),
  wheel: lazy(() => import('./wheel')),
  andarbahar: lazy(() => import('./andarbahar')),
  dragontiger: lazy(() => import('./dragontiger')),
  baccarat: lazy(() => import('./baccarat')),
  reddog: lazy(() => import('./reddog')),
  sicbo: lazy(() => import('./sicbo')),
  keno: lazy(() => import('./keno')),
  diamonds: lazy(() => import('./diamonds')),
  roulette: lazy(() => import('./roulette')),
  videopoker: lazy(() => import('./videopoker')),
  slot: lazy(() => import('./slot')),
};
