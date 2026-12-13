// Bindings, injectable dependencies and Hono context types for the /api app.
import type { Context } from 'hono';
import type { GameId } from '../shared/catalog';
import type { GameEngine } from '../shared/engine';
import type { Session } from './session';
import type { ChainClient } from './money/chain';
import type { MoneySettings } from './money/config';
import type { TelegramClient } from './notify/telegram';
import type { GoogleJwk } from './google';
import type { ContractSignatureCheck } from './signin-check';

export interface Env {
  DB: D1Database;
  /** 'testnet' (default): test credits, faucet on. 'mainnet': no grant, no faucet. */
  MODE?: string;
  /** off (default) | log (record country) | enforce (451 on start/act/sell for listed countries). */
  GEO_BLOCK?: string;
  /** Secret for /api/admin/* (header x-admin-key, for scripts). Closed when unset. */
  ADMIN_KEY?: string;
  /** Comma-separated Google emails allowed into /admin (Authorization: Bearer <Firebase ID token>). */
  ADMIN_EMAILS?: string;
  /** Firebase project for Google sign-in (default shared/firebase.ts). */
  FIREBASE_PROJECT_ID?: string;
  // ---- on-chain money (server/money/config.ts) ----
  /** on: deposits and withdrawals; anything else: off. */
  MONEY?: string;
  /** 97 (BNB Smart Chain testnet, default) or 56. */
  CHAIN_ID?: string;
  /** JSON-RPC endpoint (default: a public node for CHAIN_ID). */
  CHAIN_RPC_URL?: string;
  /** JSON map of RPC endpoints for checking smart-wallet sign-ins, e.g. {"8453":"https://…"} (default: public nodes, server/signin-check.ts). */
  SIGNIN_RPC_URLS?: string;
  /** More deposit/withdrawal networks besides CHAIN_ID, JSON (server/money/config.ts):
   *  [{"chainId":80002,"tokens":[…],"depositFactory":"0x…","depositForwarder":"0x…"}]. */
  MONEY_CHAINS?: string;
  /** TronGrid API key for TRON networks in MONEY_CHAINS (sent as TRON-PRO-API-KEY; needed for steady use of mainnet). */
  TRONGRID_API_KEY?: string;
  /** Where players send deposits. */
  DEPOSIT_ADDRESS?: string;
  /** JSON list: [{"symbol":"USDT","address":"0x…","decimals":18}]. */
  MONEY_TOKENS?: string;
  MONEY_CONFIRMATIONS?: string;
  /** Comma-separated wallet addresses that may deposit and withdraw (empty: every wallet account). */
  MONEY_ALLOWLIST?: string;
  /** Limits in USDT. */
  MONEY_MIN_DEPOSIT?: string;
  MONEY_MIN_WITHDRAW?: string;
  MONEY_AUTO_WITHDRAW_MAX?: string;
  MONEY_DAILY_WITHDRAW_MAX?: string;
  /** Public address of the withdrawal wallet (shown in the operator report). The key itself lives only in the cron worker. */
  HOT_WALLET_ADDRESS?: string;
  /** Per-account deposit addresses (contracts/deposits/, shared/deposit-address.ts). */
  DEPOSIT_FACTORY?: string;
  DEPOSIT_FORWARDER?: string;
  /** Minutes before a newly added withdrawal address can be used (default 10 on testnet, 1440 on mainnet). */
  WITHDRAW_ADDRESS_DELAY_MINUTES?: string;
  /** Deposits must be staked this many times before they can be withdrawn (default 1; 0 = off). */
  DEPOSIT_ROLLOVER?: string;
  // ---- on-chain anchoring (server/anchor/config.ts) ----
  /** on: seed commitments and settled rounds get anchored on chain; anything else: off. */
  ANCHOR?: string;
  /** StarBoxAnchor contract address. */
  ANCHOR_CONTRACT?: string;
  /** 97 (BNB Smart Chain testnet, default) or 56. CHAIN_RPC_URL is reused when it equals CHAIN_ID. */
  ANCHOR_CHAIN_ID?: string;
  /** Minutes between anchor batches (default 10). The key (ANCHOR_KEY) lives only in the cron worker. */
  ANCHOR_INTERVAL_MINUTES?: string;
  // ---- Telegram messages to the owner (server/notify/) ----
  /** on: the cron worker messages the owner and POST /api/telegram/webhook takes taps and commands; anything else: off. */
  NOTIFY?: string;
  /** off: no daily summary at 09:00 Asia/Taipei (default on while NOTIFY is on). */
  NOTIFY_DAILY?: string;
  /** Telegram user id of the owner: messages go to this chat, and the webhook ignores everyone else. */
  TELEGRAM_OWNER_ID?: string;
  /** Secret (website and cron worker). */
  TELEGRAM_BOT_TOKEN?: string;
  /** Secret (website only): Telegram sends it in X-Telegram-Bot-Api-Secret-Token (set by scripts/telegram-setup.mjs). */
  TELEGRAM_WEBHOOK_SECRET?: string;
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
  /** Chain access for deposits and withdrawals (tests pass a fake chain). `hotKey` only in the cron worker. */
  chain(settings: MoneySettings, hotKey?: string): ChainClient;
  /** Telegram Bot API client (tests pass a fake one). */
  telegram(token: string): TelegramClient;
  /** Google's Firebase ID token signing keys (tests pass their own). */
  googleKeys(): Promise<GoogleJwk[]>;
  /** Asks a smart wallet's contract whether it signed a sign-in message (ERC-1271 / ERC-6492; tests pass a fake). */
  contractSignature: ContractSignatureCheck;
}

export interface AppEnv {
  Bindings: Env;
  /** session: undefined = not looked up yet in this request. */
  Variables: { deps: Deps; session: Session | null | undefined };
}

export type C = Context<AppEnv>;
