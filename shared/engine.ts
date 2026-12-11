// Game engine contract. Each game is a pure, deterministic module in
// shared/games/<id>.ts used by:
//   - the server: plays rounds with a seeded rng and settles money;
//   - the browser: shows potential payouts and re-checks finished rounds.
// Same seeds + params + action sequence must always give the same result.
import type { Rng, SeedTriple } from './fair';
import { rngFromSeeds } from './fair';
import type { GameId } from './catalog';

export class EngineError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Throw a player-facing validation error (message is zh-TW, shown as-is). */
export function bad(message: string): never {
  throw new EngineError('BAD_INPUT', message);
}

export interface Outcome {
  /** payout = round(baseBet × payoutMult, 2 decimals). 0 = lost. An even-money
   *  win is 2.00 (stake back + equal profit). With stakeUnits 2 (blackjack
   *  double) a won hand is 4.00. */
  payoutMult: number;
  /** Short zh-TW result line for history, e.g. "莊家 19 · 你 20". */
  summary: string;
}

export interface Step<S = unknown, V = unknown> {
  /** Full server-side state, may hold hidden info (deck order, mine spots). Never sent while the round is active. */
  state: S;
  /** Client-safe snapshot. While active it must not leak hidden info; once done it may reveal everything. */
  view: V;
  /** Total stake so far in base-bet units: 1 normally, 2 after a blackjack double. The server charges increases. */
  stakeUnits: number;
  done: boolean;
  /** Set iff done. */
  outcome?: Outcome;
}

export interface GameEngine<P = any, S = any, A = any, V = any> {
  id: GameId;
  /** Validate and normalise round params coming from the client. Use bad('…') for invalid input. */
  parseParams(raw: unknown): P;
  /** Multi-step games only: validate a player action. */
  parseAction?(raw: unknown): A;
  /** Start a round. Single-step games return done: true. */
  start(rng: Rng, params: P): Step<S, V>;
  /** Multi-step games only. `rng` continues the round's stream where the previous step stopped. */
  act?(rng: Rng, state: S, action: A): Step<S, V>;
  /** Upper bound of payoutMult for these params (used for the max-payout limit). */
  maxPayoutMult(params: P): number;
  /** Params kept only so old rounds still replay (e.g. blackjack's single-deck table); new rounds refuse them. */
  isLegacy?(params: P): boolean;
}

/** Optional RTP check cases a game module exports as `rtpCases` (run by scripts/simulate.ts). */
export interface RtpCase {
  label: string;
  params: unknown;
  /** Multi-step games: next action from the current view. Single-step games omit it. */
  policy?: (view: any, stepIndex: number) => unknown;
  /** Documented RTP for comparison, e.g. 0.99. */
  expected?: number;
  /** Rounds to simulate (default 200_000). */
  rounds?: number;
}

/** Re-run a finished round from its revealed seeds (used by the fairness checker and tests). */
export function replay<P, S, A, V>(engine: GameEngine<P, S, A, V>, seeds: SeedTriple, rawParams: unknown, rawActions: unknown[] = []): Step<S, V> {
  const rng = rngFromSeeds(seeds);
  let step = engine.start(rng, engine.parseParams(rawParams));
  for (const raw of rawActions) {
    if (step.done) break;
    if (!engine.act || !engine.parseAction) throw new EngineError('NOT_MULTI_STEP', `${engine.id} has no actions`);
    step = engine.act(rng, step.state, engine.parseAction(raw));
  }
  return step;
}

/** Payout of a settled round in cents: amount × payoutMult, rounded down to the cent.
 *  Rounding to the nearest cent let tiny bets beat the house (0.10 × 1.05x = 0.105 → 0.11,
 *  RTP 103.7%); rounds settled before 2026-12-12 used that rule (see legacyPayoutCents). */
export function payoutCents(amountCents: number, payoutMult: number): number {
  return Math.floor(amountCents * payoutMult + 1e-6);
}

/** The pre-2026-12-12 payout rule (nearest cent), kept so old rounds still verify. */
export function legacyPayoutCents(amountCents: number, payoutMult: number): number {
  return Math.round(amountCents * payoutMult + 1e-7);
}

/** Round to 2 decimals (money and displayed multipliers). */
export function r2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}

/** Placeholder until a game's engine is implemented. */
export function notImplemented(id: GameId): GameEngine {
  const fail = (): never => {
    throw new EngineError('NOT_READY', '這款遊戲還在準備中。');
  };
  return { id, parseParams: fail, start: fail, maxPayoutMult: () => 0 };
}
