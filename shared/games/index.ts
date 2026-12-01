// Engine registry. Each game module exports `engine` (see shared/engine.ts).
// Do not edit per game — replace the game's own file instead.
import type { GameId } from '../catalog';
import type { GameEngine } from '../engine';
import { engine as blackjack } from './blackjack';
import { engine as crash } from './crash';
import { engine as dice } from './dice';
import { engine as mines } from './mines';
import { engine as plinko } from './plinko';
import { engine as flip } from './flip';
import { engine as limbo } from './limbo';
import { engine as slide } from './slide';
import { engine as pump } from './pump';
import { engine as hilo } from './hilo';
import { engine as chicken } from './chicken';
import { engine as tower } from './tower';
import { engine as rps } from './rps';
import { engine as bars } from './bars';
import { engine as wheel } from './wheel';
import { engine as andarbahar } from './andarbahar';
import { engine as dragontiger } from './dragontiger';
import { engine as baccarat } from './baccarat';
import { engine as reddog } from './reddog';
import { engine as sicbo } from './sicbo';
import { engine as keno } from './keno';
import { engine as diamonds } from './diamonds';
import { engine as roulette } from './roulette';
import { engine as videopoker } from './videopoker';
import { engine as slot } from './slot';

export const ENGINES: Record<GameId, GameEngine> = {
  blackjack, crash, dice, mines, plinko, flip, limbo, slide, pump, hilo, chicken, tower, rps, bars, wheel,
  andarbahar, dragontiger, baccarat, reddog, sicbo, keno, diamonds, roulette, videopoker, slot,
};
