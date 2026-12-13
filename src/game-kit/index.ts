// Game kit: everything a game screen needs (see ./types.ts for the contract).
export { GameScreen } from './GameScreen';
export { useBet, getBet, setBet } from './bet';
export { useRound, finishRound } from './round';
export { useAutoPlay, AutoPlayRule, AUTO_GAP, AUTO_SPACING } from './autoplay';
export type { AutoPlay, AutoPlayOptions } from './autoplay';
export { resyncGameScreen, useGameScreenKey } from './resync';
export { revealCard, RevealHost } from './reveal';
export type { RevealResult } from './reveal';
export { CardFace, CardBack, CardThumb } from './CardFace';
export { sfx } from '../lib/sound';
export type { SfxName } from '../lib/sound';
export { haptic } from '../lib/haptics';
export type { HapticKind } from '../lib/haptics';
export { useFullMotion, spring } from '../lib/motion';
export { fmtMoney, fmtMult, fmtSigned, fmtPct, payoutOf } from '../lib/format';
export type { GameAction, GameScreenProps, BetState, RoundApi } from './types';
