// HTTP API contract between the app (src/api) and Pages Functions (server/).
// All routes live under /api, same origin as the app; the session is an
// httpOnly cookie. Money is USDT as a number with 2 decimals (the server keeps
// integer cents). Times are epoch milliseconds.
//
// Success: { ok: true, ...body }   Failure: { ok: false, error: { code, message } }
// `message` is zh-TW and safe to show to players as-is.
import type { GameId } from './catalog';
import type { Rarity } from './cards';

export type ErrorCode =
  | 'NO_SESSION' // 401: call POST /api/session (guest) or sign in
  | 'BAD_INPUT' // 400: invalid params/action (message explains)
  | 'INSUFFICIENT_FUNDS' // 402
  | 'ROUND_ACTIVE' // 409: finish the active round of this game first (body.round has it)
  | 'ROUND_OVER' // 409: action on a finished round
  | 'ROUND_CHANGED' // 409: the round moved on since the step the action was based on (body.round has it)
  | 'NOT_FOUND' // 404
  | 'LIMIT' // 400: amount outside min/max or max payout exceeded
  | 'RATE_LIMITED' // 429
  | 'COOLDOWN' // 429: faucet not ready (body.nextClaimAt)
  | 'PAUSED' // 503: operator paused play
  | 'GEO_BLOCKED' // 451
  | 'SIGNATURE' // 401: wallet signature invalid/expired (503: a smart wallet's signature couldn't be checked right now)
  | 'FORBIDDEN' // 403
  | 'NOT_READY' // 503: game not available yet
  | 'AGE_REQUIRED' // 403: confirm 18+ first (POST /api/limits/adult)
  | 'SELF_PAUSED' // 403: the player's own break or self-exclusion (body.pause)
  | 'PLAY_LIMIT' // 403: over a limit the player set (body.limit, body.left)
  | 'INTERNAL'; // 500

export interface ApiError {
  ok: false;
  error: { code: ErrorCode; message: string };
  /** ROUND_ACTIVE / ROUND_OVER / ROUND_CHANGED: the round in question (resume or show it). */
  round?: RoundResponse;
  /** COOLDOWN: when the faucet can be claimed again. */
  nextClaimAt?: number;
  /** SELF_PAUSED: the break or self-exclusion in force. */
  pause?: PlayPauseDTO;
  /** PLAY_LIMIT: which limit, and how much can still be staked within it (USDT). */
  limit?: PlayLimitKey;
  left?: number;
}

/** Plain success (logout, admin pause). */
export interface OkResponse { ok: true }

// ---------- config & account ----------

export interface ConfigDTO {
  /** 'testnet': balances are test credits (free top-ups, no withdrawals). */
  mode: 'testnet' | 'mainnet';
  network: { chainId: number; name: string };
  currency: 'USDT';
  minBet: number;
  maxBet: number;
  /** Largest payout a single round may produce. */
  maxPayout: number;
  buybackHours: number;
  faucet: { amount: number; cooldownMinutes: number } | null;
  paused: boolean;
  /** On-chain deposits and withdrawals; null when turned off. */
  money: MoneyConfigDTO | null;
}

export interface MoneyTokenDTO {
  /** e.g. 'USDT'. Every token counts 1:1 toward the USDT balance. */
  symbol: string;
  /** Token contract (checksummed). */
  address: string;
  decimals: number;
}

/** How a network's addresses and transactions look: 'evm' (0x… addresses) or 'tron' ("T…" addresses;
 *  no sending from a signed-in wallet there, only to the personal deposit address). */
export type MoneyFamily = 'evm' | 'tron';

/** One network that deposits and withdrawals can use. Every token on every network counts 1:1 toward the one USDT balance. */
export interface MoneyNetworkDTO {
  chainId: number;
  /** Stable short id, e.g. 'bsc', 'polygon', 'base', 'ethereum'. */
  key: string;
  family: MoneyFamily;
  /** e.g. 「BNB Smart Chain 測試網」 (in the player's language). */
  chainName: string;
  /** For pickers, e.g. 「BNB Chain」「Polygon」. */
  shortName: string;
  /** Block explorer home page. Links: explorerTx / explorerAddress. */
  explorer: string;
  /** Link templates: {hash} = 0x transaction hash, {txid} = the same without 0x, {address} = as shown here. */
  explorerTx: string;
  explorerAddress: string;
  /** The coin network fees are paid in: BNB, POL, ETH, TRX; and its decimals (TRX 6, the others 18). */
  nativeSymbol: string;
  nativeDecimals: number;
  /** Where test coins for the fee are given out (test networks), else null. */
  nativeFaucetUrl: string | null;
  /** Shared deposit address (a transfer from your signed-in wallet); null = only personal addresses on this network. */
  depositAddress: string | null;
  tokens: MoneyTokenDTO[];
  /** Blocks to wait before a deposit counts. */
  confirmations: number;
  /** Smallest deposit credited on this network (can be higher than config.money.minDeposit, e.g. on TRON). */
  minDeposit: number;
  /** Test network: each token has a public faucet() that mints test coins to the caller (needs a little of nativeSymbol for the fee). */
  testTokens: boolean;
  /** Every account has its own deposit address here (MoneyResponse.networks[].depositAddress). */
  personalAddresses: boolean;
}

export interface MoneyConfigDTO {
  /** chainId … personalAddresses below describe the main network (networks[0]); networks lists them all. */
  chainId: number;
  chainName: string;
  /** Block explorer, e.g. https://testnet.bscscan.com (append /tx/<hash>). */
  explorer: string;
  /** Deposits = a token transfer from your signed-in wallet to this address. */
  depositAddress: string;
  tokens: MoneyTokenDTO[];
  /** Blocks to wait before a deposit counts. */
  confirmations: number;
  minDeposit: number;
  minWithdraw: number;
  /** Withdrawals up to this amount, within dailyWithdrawMax per 24 h, are paid automatically; larger ones wait for review. */
  autoWithdrawMax: number;
  dailyWithdrawMax: number;
  /** Test network: each token has a public faucet() that mints test coins to the caller (needs a little test BNB for gas). */
  testTokens: boolean;
  /** Every account has its own deposit address (MoneyResponse.depositAddress): send from anywhere, e.g. an exchange. */
  personalAddresses: boolean;
  /** A newly added withdrawal address can be used after this many minutes. */
  withdrawAddressDelayMinutes: number;
  /** Deposits must be staked this many times before they can be withdrawn (0 = no requirement). */
  rollover: number;
  /** Every network, the main one first. The limits above (min, auto, daily, delay, rollover) count across all of them. */
  networks: MoneyNetworkDTO[];
}

export interface StatsDTO {
  /** Total staked (incl. doubles). */
  wagered: number;
  /** Total received from sell-backs. */
  returned: number;
  /** returned − wagered (realised P&L). */
  net: number;
  plays: number;
  /** Rounds where payout > stake. */
  wins: number;
  /** Buyback value of cards still waiting to be sold back. */
  pending: number;
  pendingCount: number;
}

export interface AccountDTO {
  id: string;
  kind: 'guest' | 'wallet' | 'google';
  /** Checksummed address for wallet accounts. */
  address: string | null;
  /** Google accounts: the Google email (only ever sent to the player themself). */
  email: string | null;
  /** Short display name, e.g. "訪客 4821", "玩家 4821" (Google) or "0x7a3f…9c2E". */
  displayName: string;
  balance: number;
  stats: StatsDTO;
  /** Next faucet claim time (testnet), null = available now. */
  faucetNextAt: number | null;
  createdAt: number;
  /** Responsible play: 18+ confirmed, play-time reminder, break or self-exclusion in force. */
  play: { adult: boolean; reminderMinutes: number; pause: PlayPauseDTO | null };
}

// ---------- responsible play ----------

/** Rolling windows: day = the last 24 hours, week = the last 7 days. Loss = staked − paid out. */
export type PlayLimitKey = 'wagerDay' | 'wagerWeek' | 'lossDay' | 'lossWeek';
export const PLAY_LIMIT_KEYS: readonly PlayLimitKey[] = ['wagerDay', 'wagerWeek', 'lossDay', 'lossWeek'];

export interface PlayPauseDTO {
  /** 'break' = cooling-off (24 h / 7 d / 30 d), 'exclude' = self-exclusion (6 months, 1 year, for good). */
  kind: 'break' | 'exclude';
  until: number;
  forever: boolean;
}

export interface PlayLimitsDTO {
  adult: boolean;
  /** Limits in force now (USDT), null = none. */
  limits: Record<PlayLimitKey, number | null>;
  /** Raised or removed limits wait 24 hours: the new values (null = removed) and when they apply. */
  pending: { limits: Partial<Record<PlayLimitKey, number | null>>; at: number } | null;
  /** Staked / lost within each window so far (loss can be negative when ahead). */
  used: Record<PlayLimitKey, number>;
  pause: PlayPauseDTO | null;
  /** Play-time reminder interval, 0 = off. */
  reminderMinutes: number;
}
export interface PlayLimitsResponse { ok: true; limits: PlayLimitsDTO }

/** Only the fields sent change. A limit: USDT amount or null (remove). */
export interface SetPlayLimitsRequest extends Partial<Record<PlayLimitKey, number | null>> {
  reminderMinutes?: number;
}
export const REMINDER_CHOICES: readonly number[] = [0, 15, 30, 60, 120];

export type PausePeriod = '24h' | '7d' | '30d' | '6m' | '1y' | 'forever';
export interface PauseSelfRequest { kind: 'break' | 'exclude'; period: PausePeriod }

export interface MeResponse { ok: true; account: AccountDTO; config: ConfigDTO }
export interface ConfigResponse { ok: true; config: ConfigDTO }

// ---------- rounds ----------

export interface FairnessRef {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  /** Revealed once the player rotates seeds; null before. */
  serverSeed: string | null;
}

export interface PlayDTO {
  id: string;
  game: GameId;
  /** Base bet. */
  amount: number;
  /** Total stake (amount × stakeUnits). */
  stake: number;
  params: unknown;
  status: 'active' | 'settled';
  /** Player actions applied so far. Send it back with the next action (ActRequest.step). */
  steps: number;
  /** Payout ÷ stake, 2 decimals; null while active. */
  mult: number | null;
  /** Buyback value of the minted card (= amount × payoutMult); null while active. */
  payout: number | null;
  summary: string | null;
  createdAt: number;
  settledAt: number | null;
  fairness: FairnessRef;
}

export type CardStatus = 'escrow' | 'sold' | 'kept' | 'expired';

export interface CardDTO {
  id: string;
  /** Card face id from shared/cards.ts (c01…c20). */
  cardId: string;
  rarity: Rarity;
  /** Buyback value (USDT). 0 = keepsake only. */
  buyback: number;
  /** escrow = can be sold back until expiresAt, then sold back automatically; kept = no buyback value;
   *  sold = sold back (by the player or automatically at expiresAt); expired = only on cards from before 2026-12-12. */
  status: CardStatus;
  obtainedAt: number;
  /** End of the buyback window (null when buyback is 0). */
  expiresAt: number | null;
  soldAt: number | null;
  playId: string;
  game: GameId;
  stake: number;
  mult: number;
}

/** Response of start / act / wait / active-round queries. */
export interface RoundResponse<V = unknown> {
  ok: true;
  play: PlayDTO;
  /** Engine view (see the game's engine module for its shape). */
  view: V;
  done: boolean;
  /** Present when done. */
  card: CardDTO | null;
  /** Balance after this step. */
  balance: number;
  /** Server clock, for time-based games (crash). */
  serverNow: number;
}

export interface StartRoundRequest { amount: number; params: unknown }
export interface ActRequest {
  action: unknown;
  /** play.steps of the round the player was looking at; a round that has moved on since answers 409 ROUND_CHANGED. */
  step?: number;
}
export interface ActiveRoundsResponse<V = unknown> { ok: true; rounds: RoundResponse<V>[] }

// ---------- cards, history, fairness, wallet ----------

export interface CardsResponse {
  ok: true;
  cards: CardDTO[];
  /** GET /api/cards pages newest first (limit ≤ 500, default 200); pass it back as ?cursor=. */
  nextCursor?: string | null;
}
export interface SellRequest { ids?: string[]; all?: boolean }
export interface SellResponse { ok: true; sold: number; total: number; balance: number; cards: CardDTO[] }
export interface KeepRequest { ids: string[] }
export interface CardSummaryResponse {
  ok: true;
  /** Cards the player still holds (escrow + kept + expired), per card face id (c01…c20). */
  owned: Record<string, number>;
  /** Cards that can be sold back right now. */
  escrow: { count: number; total: number; nextExpiresAt: number | null };
}

export interface PlaysResponse { ok: true; plays: PlayDTO[]; nextCursor: string | null }
export interface PlayDetailResponse<V = unknown> {
  ok: true;
  play: PlayDTO;
  actions: unknown[];
  view: V | null;
  card: CardDTO | null;
  /** Where this settled round sits in an on-chain anchor batch; null until it is in one (docs/anchor/README.md). */
  anchor: AnchorProofDTO | null;
  /** The same for the seed commitment (server seed fingerprint) this round used. */
  seedAnchor: SeedAnchorProofDTO | null;
  /** Minutes between anchor batches while anchoring is on; null when it is off. */
  anchorIntervalMinutes: number | null;
}

/** A record's place in an anchored batch: hash `leaf` up with `proof` (sorted pairs) to get `root`. */
export interface AnchorProofDTO {
  /** pending: in a batch whose transaction isn't confirmed yet; done: confirmed on chain. */
  status: 'pending' | 'done';
  root: string;
  txHash: string;
  /** Block explorer page of the transaction (done only). */
  explorerUrl: string | null;
  /** StarBoxAnchor contract that emitted Anchored(root, count, firstSeq). */
  contract: string;
  chainId: number;
  /** Position in the batch. */
  index: number;
  /** Sibling hashes from the leaf up to the root. */
  proof: string[];
  leaf: string;
  /** When the confirmation was seen (epoch ms); null while pending. */
  anchoredAt: number | null;
}

export interface SeedAnchorProofDTO extends AnchorProofDTO {
  /** Inputs of the seed leaf besides the fingerprint (play.fairness.serverSeedHash). */
  seedId: string;
  seedCreatedAt: number;
}

export interface FairnessDTO {
  active: { serverSeedHash: string; clientSeed: string; nonce: number };
  /** Most recent first. */
  revealed: { serverSeed: string; serverSeedHash: string; clientSeed: string; nonces: number; revealedAt: number }[];
}
export interface FairnessResponse { ok: true; fairness: FairnessDTO }
/** 1–64 printable characters. */
export interface ClientSeedRequest { clientSeed: string }

export interface LedgerEntryDTO {
  id: string;
  kind: 'grant' | 'faucet' | 'bet' | 'buyback' | 'adjust' | 'deposit' | 'withdraw' | 'withdraw_refund';
  /** Signed amount. */
  amount: number;
  balanceAfter: number;
  ref: string | null;
  createdAt: number;
}
export interface LedgerResponse { ok: true; entries: LedgerEntryDTO[]; nextCursor: string | null }
export interface FaucetResponse { ok: true; balance: number; nextClaimAt: number }

// ---------- money (on-chain deposits and withdrawals) ----------

export interface DepositDTO {
  id: string;
  /** The network it arrived on (config.money.networks). */
  chainId: number;
  token: string;
  amount: number;
  txHash: string;
  /** credited: added to the balance. unmatched: held for the operator (to the shared address from an address that isn't this account's wallet). */
  status: 'credited' | 'unmatched';
  createdAt: number;
}

/** A deposit transaction the app reported, still being checked. */
export interface PendingDepositDTO {
  chainId: number;
  txHash: string;
  status: 'pending' | 'failed';
  createdAt: number;
}

/** review: waits for the operator · queued/signed/sent: being paid · done · failed/rejected/cancelled: refunded to the balance. */
export type WithdrawalStatus = 'review' | 'queued' | 'signed' | 'sent' | 'done' | 'failed' | 'rejected' | 'cancelled';

export interface WithdrawalDTO {
  id: string;
  /** The network it is paid on. */
  chainId: number;
  token: string;
  amount: number;
  /** Where it is paid: the account's own wallet or a saved withdrawal address. */
  toAddress: string;
  status: WithdrawalStatus;
  txHash: string | null;
  createdAt: number;
  doneAt: number | null;
}

/** GET /api/wallet/money */
export interface MoneyResponse {
  ok: true;
  /** This account may deposit and withdraw (signed in with a wallet or Google, and on the allow list when there is one). */
  allowed: boolean;
  balance: number;
  deposits: DepositDTO[];
  pending: PendingDepositDTO[];
  withdrawals: WithdrawalDTO[];
  /** This account's own deposit address on the main network (config.money.personalAddresses), else null. */
  depositAddress: string | null;
  /** Saved withdrawal addresses on the main network (a wallet account's own wallet is always first and usable at once). */
  withdrawAddresses: WithdrawAddressDTO[];
  /** Still to stake before the balance can be withdrawn (deposits are played through config.money.rollover times). */
  wagerDue: number;
  /** The same two for every network (config.money.networks order). Deposits, pending and withdrawals above cover every network. */
  networks: MoneyNetworkState[];
}

export interface MoneyNetworkState {
  chainId: number;
  /** This account's own deposit address on this network (networks[].personalAddresses), else null. */
  depositAddress: string | null;
  withdrawAddresses: WithdrawAddressDTO[];
}

export interface WithdrawAddressDTO {
  address: string;
  label: string | null;
  createdAt: number;
  /** Usable from this time (new addresses wait config.money.withdrawAddressDelayMinutes). */
  activeAt: number;
  /** The signed-in wallet itself (can't be removed). */
  own: boolean;
}

/** POST /api/wallet/withdraw-addresses → { ok, addresses } (the address book of that network). chainId defaults to the main network. */
export interface AddWithdrawAddressRequest { address: string; label?: string; chainId?: number }
/** POST /api/wallet/withdraw-addresses/remove → { ok, addresses } */
export interface RemoveWithdrawAddressRequest { address: string; chainId?: number }
export interface WithdrawAddressesResponse { ok: true; chainId: number; addresses: WithdrawAddressDTO[] }

/** POST /api/wallet/deposits — right after the wallet broadcast the transfer (on chainId, default the main network). */
export interface DepositReportRequest { txHash: string; chainId?: number }
export interface DepositReportResponse {
  ok: true;
  /** pending: not confirmed yet (ask GET /api/wallet/money again in a few seconds). */
  status: 'pending' | 'done' | 'failed';
  /** Deposits credited by this transaction (status done). */
  credited: DepositDTO[];
  balance: number;
}

/** POST /api/wallet/withdrawals */
export interface WithdrawRequest {
  /** The network to be paid on (default the main network); token is one of that network's symbols. */
  chainId?: number;
  token: string;
  amount: number;
  /** A usable saved withdrawal address; default the account's own wallet (wallet accounts). */
  toAddress?: string;
}
/** Also POST /api/wallet/withdrawals/:id/cancel (only while review or queued). */
export interface WithdrawResponse { ok: true; withdrawal: WithdrawalDTO; balance: number }

export interface WinFeedItem { game: GameId; displayName: string; stake: number; mult: number; payout: number; at: number }
export interface WinFeedResponse { ok: true; wins: WinFeedItem[] }

// ---------- wallet sign-in (Sign-In with Ethereum, EIP-4361) ----------

export interface NonceRequest { address: string; chainId: number }
export interface NonceResponse { ok: true; message: string }
export interface VerifyRequest { message: string; signature: string }
/** Firebase ID token from a Google sign-in in the browser. */
export interface GoogleSignInRequest { idToken: string }

// ---------- operator (header x-admin-key) ----------

export interface PauseRequest { paused: boolean }
export interface AdminPayouts {
  /** Buyback value of every card minted (what the games paid out). */
  minted: number;
  /** Sold back for balance. */
  realised: number;
  /** Still sellable (open buyback liability). */
  pending: number;
  kept: number;
  expired: number;
}
export interface AdminGameReport {
  game: GameId;
  rounds: number;
  turnover: number;
  payouts: AdminPayouts;
  /** minted ÷ turnover (null without turnover). */
  rtp: number | null;
  /** realised ÷ turnover. */
  realisedRtp: number | null;
}
export interface AdminReportResponse {
  ok: true;
  generatedAt: number;
  mode: 'testnet' | 'mainnet';
  paused: boolean;
  players: { total: number; guests: number; wallets: number };
  rounds: { settled: number; active: number };
  /** Total staked (incl. doubles) on settled and active rounds. */
  turnover: number;
  payouts: AdminPayouts;
  rtp: number | null;
  realisedRtp: number | null;
  /** = payouts.pending */
  pendingLiability: number;
  games: AdminGameReport[];
}

// ---------- routes ----------
//
// GET  /api/config                     → { ok, config }                (public)
// GET  /api/me                         → MeResponse                    (401 NO_SESSION if no cookie)
// POST /api/session                    → MeResponse                    (creates guest + cookie; returns existing if valid)
// POST /api/auth/nonce   NonceRequest  → NonceResponse
// POST /api/auth/verify  VerifyRequest → MeResponse                    (switches session to the wallet's account)
// POST /api/auth/google GoogleSignInRequest → MeResponse              (switches session to the Google account's account)
// POST /api/auth/logout                → { ok }                        (clears cookie)
// POST /api/games/:game/start  StartRoundRequest → RoundResponse
// POST /api/plays/:id/act      ActRequest        → RoundResponse
// GET  /api/plays/:id/wait             → RoundResponse                 (time-based games: resolves when settled)
// GET  /api/plays/active?game=         → { ok, rounds: RoundResponse[] }
// GET  /api/plays?game=&cursor=&limit= → PlaysResponse
// GET  /api/plays/:id                  → PlayDetailResponse
// GET  /api/cards?status=&cursor=&limit= → CardsResponse
// GET  /api/cards/summary              → CardSummaryResponse
// POST /api/cards/sell   SellRequest   → SellResponse
// POST /api/cards/keep   KeepRequest   → CardsResponse
// GET  /api/fairness                   → FairnessResponse
// POST /api/fairness/client-seed {clientSeed} → FairnessResponse
// POST /api/fairness/rotate            → FairnessResponse
// POST /api/wallet/faucet              → FaucetResponse
// GET  /api/wallet/ledger?cursor=      → LedgerResponse
// GET  /api/feed/wins                  → WinFeedResponse
// GET  /api/limits                     → PlayLimitsResponse
// POST /api/limits/adult               → PlayLimitsResponse            (confirms 18+)
// POST /api/limits  SetPlayLimitsRequest → PlayLimitsResponse
// POST /api/limits/pause PauseSelfRequest → PlayLimitsResponse
// GET  /api/admin/report               → AdminReportResponse (header x-admin-key)
// POST /api/admin/pause  PauseRequest  → { ok, paused }      (header x-admin-key)
