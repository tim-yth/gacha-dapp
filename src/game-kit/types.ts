// Game kit contract: how every game screen plugs into the app.
// The frontend platform agent implements these in src/game-kit/index.ts;
// game agents build src/games/<id>/index.tsx against them. Keep this file
// stable — extend with optional fields only.
import type { ReactNode } from 'react';
import type { GameId } from '../../shared/catalog';
import type { RoundResponse } from '../../shared/api-types';

export interface GameAction {
  /** Button label, e.g. '開始'、'叫牌'、'領取 2.35x'. */
  label: string;
  onPress: () => void;
  /** primary = tinted prominent glass (at most one per screen) · secondary = plain glass ·
   *  success = green (cash out) · destructive = red. Default primary. */
  tone?: 'primary' | 'secondary' | 'success' | 'destructive';
  disabled?: boolean;
  loading?: boolean;
  /** Optional second line, e.g. '下注 10.00 USDT'. */
  detail?: string;
  /** Press and hold (~400 ms, touch or mouse) calls this instead of onPress; keys still press once. */
  onLongPress?: () => void;
  /** Running on its own (e.g. auto play): the button pulses until the game turns it off. */
  active?: boolean;
}

export interface GameScreenProps {
  gameId: GameId;
  /** The play area. It fills the space between the navigation bar and the bet
   *  panel (a flex child with container-type: size; use cqw/cqh units to scale). */
  stage: ReactNode;
  /** Game-specific inputs inside the bet panel above the buttons
   *  (segmented controls, sliders, number pickers). Keep it to ≤ 2 rows. */
  controls?: ReactNode;
  /** 1–4 buttons laid out in one row at the bottom of the bet panel (4 get tighter padding). */
  actions: GameAction[];
  /** A round is in progress: the amount control is locked. */
  roundActive?: boolean;
  /** Extra rules for the info sheet (name, pitch, RTP and fairness are added by the kit). */
  rules?: ReactNode;
  /** Optional CSS background for the stage (games with their own scenery, e.g. a felt table). */
  stageBackground?: string;
  /** Brightness of that scenery, so the floating title and buttons stay legible.
   *  Defaults to 'dark' when stageBackground is set, otherwise follows the theme. */
  stageTone?: 'light' | 'dark';
  /** Highest multiplier the current settings can pay (games where the player picks it, e.g. limbo):
   *  the amount is limited so the payout stays within the single-round cap, and the panel says so. */
  maxPayoutMult?: number;
}

export interface BetState {
  /** Current base bet in USDT (2 decimals); starts at 1.00 each time the game is opened. */
  amount: number;
  setAmount(v: number): void;
  /** Within min/max and not more than the balance. */
  valid: boolean;
  /** zh-TW reason when invalid. */
  error: string | null;
}

export interface RoundApi<V> {
  /** Current round from the server (active or the last finished one), or null when idle. */
  round: RoundResponse<V> | null;
  /** A request is in flight. */
  busy: boolean;
  /** Start a round with the current bet amount. The kit shows errors as a banner and rethrows. */
  start(params: unknown): Promise<RoundResponse<V>>;
  /** Multi-step games: send a player action. */
  act(action: unknown): Promise<RoundResponse<V>>;
  /** Time-based games (crash): resolves when the server settles the round. */
  wait(): Promise<RoundResponse<V>>;
  /** Call after your end-of-round animation. Shows the card reveal (pack tear → flip),
   *  the result banner, plays win/lose sound + haptic, refreshes balance. Resolves when
   *  the reveal is dismissed (immediately in quick-reveal mode). `quick`: banner only for this
   *  round, whatever the setting (auto play). */
  finish(r: RoundResponse<V>, opts?: { quick?: boolean }): Promise<void>;
  /** Back to idle (clears `round`). */
  reset(): void;
}

// Implemented in src/game-kit/index.ts:
//   export function GameScreen(props: GameScreenProps): JSX.Element
//   export function useBet(gameId: GameId): BetState
//   export function useRound<V>(gameId: GameId): RoundApi<V>
//     – on mount it resumes this game's active round (round.done === false) if there is one.
//   export { sfx, type SfxName } from '../lib/sound'
//   export { haptic } from '../lib/haptics'      // 'selection' | 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error'
//   export function useFullMotion(): boolean      // false when the system or the in-app setting reduces motion
//   export { fmtMoney, fmtMult, fmtSigned, fmtPct } from '../lib/format'
//   UI primitives for `controls` come from src/ui (Segmented, Slider, Stepper, Switch, Button, …).
