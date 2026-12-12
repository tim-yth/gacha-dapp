// Lazy game screens, one chunk per game. Do not edit per game — replace the game's own folder.
import { lazyChunk } from '../lib/stale';
import type { ComponentType, LazyExoticComponent } from 'react';
import type { GameId } from '../../shared/catalog';

export const GAME_SCREENS: Record<GameId, LazyExoticComponent<ComponentType>> = {
  blackjack: lazyChunk(() => import('./blackjack')),
  crash: lazyChunk(() => import('./crash')),
  dice: lazyChunk(() => import('./dice')),
  mines: lazyChunk(() => import('./mines')),
  plinko: lazyChunk(() => import('./plinko')),
  flip: lazyChunk(() => import('./flip')),
  limbo: lazyChunk(() => import('./limbo')),
  slide: lazyChunk(() => import('./slide')),
  pump: lazyChunk(() => import('./pump')),
  hilo: lazyChunk(() => import('./hilo')),
  chicken: lazyChunk(() => import('./chicken')),
  tower: lazyChunk(() => import('./tower')),
  rps: lazyChunk(() => import('./rps')),
  bars: lazyChunk(() => import('./bars')),
  wheel: lazyChunk(() => import('./wheel')),
  andarbahar: lazyChunk(() => import('./andarbahar')),
  dragontiger: lazyChunk(() => import('./dragontiger')),
  baccarat: lazyChunk(() => import('./baccarat')),
  reddog: lazyChunk(() => import('./reddog')),
  sicbo: lazyChunk(() => import('./sicbo')),
  keno: lazyChunk(() => import('./keno')),
  diamonds: lazyChunk(() => import('./diamonds')),
  roulette: lazyChunk(() => import('./roulette')),
  videopoker: lazyChunk(() => import('./videopoker')),
  slot: lazyChunk(() => import('./slot')),
};
