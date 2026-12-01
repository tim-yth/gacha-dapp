// Bindings, injectable dependencies and Hono context types for the /api app.
import type { Context } from 'hono';
import type { GameId } from '../shared/catalog';
import type { GameEngine } from '../shared/engine';
import type { Session } from './session';

export interface Env {
  DB: D1Database;
  /** 'testnet' (default): test credits, faucet on. 'mainnet': no grant, no faucet. */
  MODE?: string;
  /** off (default) | log (record country) | enforce (451 on start/act/sell for listed countries). */
  GEO_BLOCK?: string;
  /** Secret for /api/admin/* (header x-admin-key). Admin routes are closed when unset. */
  ADMIN_KEY?: string;
}

/** Clock and pacing for time-based games (crash). */
export interface CrashTiming {
  /** Multiplier `ms` after take-off (2 decimals, floored). */
  multAt(ms: number): number;
  /** Milliseconds after take-off at which `mult` is reached. */
  msFor(mult: number): number;
}

export interface Deps {
  engines: Record<GameId, GameEngine>;
  /** Timing of the crash game (from shared/games/crash.ts); null until that module exports it. */
  crash: CrashTiming | null;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** Long-poll budget of GET /plays/:id/wait. */
  waitMaxMs: number;
  /** How often a waiting request re-checks the round (catches a cash-out made elsewhere). */
  waitPollMs: number;
}

export interface AppEnv {
  Bindings: Env;
  /** session: undefined = not looked up yet in this request. */
  Variables: { deps: Deps; session: Session | null | undefined };
}

export type C = Context<AppEnv>;
