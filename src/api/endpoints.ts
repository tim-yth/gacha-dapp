// One typed function per /api route (see the route table in shared/api-types.ts).
// Responses that carry `balance` update the account store automatically (client.ts).
import type { GameId } from '../../shared/catalog';
import type {
  ActiveRoundsResponse, AdminReportResponse, CardStatus, CardSummaryResponse, CardsResponse, ConfigResponse,
  DepositReportRequest, DepositReportResponse, FairnessResponse, FaucetResponse, GoogleSignInRequest, KeepRequest, LedgerResponse, MeResponse,
  MoneyResponse, NonceRequest, NonceResponse, OkResponse, PauseSelfRequest, PlayDetailResponse, PlayLimitsResponse, PlaysResponse,
  RoundResponse, SellRequest, SellResponse, SetPlayLimitsRequest, StartRoundRequest, VerifyRequest, WinFeedResponse, WithdrawRequest,
  WithdrawResponse, AddWithdrawAddressRequest, RemoveWithdrawAddressRequest, WithdrawAddressesResponse,
} from '../../shared/api-types';
import { api } from './client';

type Query = Record<string, string | number | null | undefined>;

function qs(query: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

const seg = encodeURIComponent;

// ---------- config & session ----------

export const getConfig = (signal?: AbortSignal) => api.get<ConfigResponse>('/api/config', signal);

/** 401 NO_SESSION when there is no valid session cookie. */
export const getMe = (signal?: AbortSignal) => api.get<MeResponse>('/api/me', signal);

/** Creates a guest account + session cookie (returns the current account if the cookie is still valid). */
export const createSession = () => api.post<MeResponse>('/api/session');

// ---------- wallet sign-in ----------

/** Text for the wallet to sign (personal_sign). Then call useAccount().signIn(message, signature). */
export const requestSignInMessage = (req: NonceRequest) => api.post<NonceResponse>('/api/auth/nonce', req);

export const verifySignIn = (req: VerifyRequest) => api.post<MeResponse>('/api/auth/verify', req);

/** Google sign-in: the Firebase ID token from the popup. 401 SIGNATURE when it can't be confirmed. */
export const googleSignIn = (req: GoogleSignInRequest) => api.post<MeResponse>('/api/auth/google', req);

export const logoutSession = () => api.post<OkResponse>('/api/auth/logout');

// ---------- rounds ----------

export const startRound = <V = unknown>(game: GameId, req: StartRoundRequest, signal?: AbortSignal) =>
  api.post<RoundResponse<V>>(`/api/games/${seg(game)}/start`, req, signal);

/** `step`: play.steps of the round on screen, so a round that moved on meanwhile is refused (409 ROUND_CHANGED). */
export const actRound = <V = unknown>(playId: string, action: unknown, step?: number, signal?: AbortSignal) =>
  api.post<RoundResponse<V>>(`/api/plays/${seg(playId)}/act`, { action, step }, signal);

/** Time-based games (crash): long-polls up to ~55 s; returns the round still active when it timed out — call again. */
export const waitRound = <V = unknown>(playId: string, signal?: AbortSignal) =>
  api.get<RoundResponse<V>>(`/api/plays/${seg(playId)}/wait`, signal);

export const getActiveRounds = <V = unknown>(game?: GameId, signal?: AbortSignal) =>
  api.get<ActiveRoundsResponse<V>>(`/api/plays/active${qs({ game })}`, signal);

export const listPlays = (query: { game?: GameId; cursor?: string | null; limit?: number } = {}, signal?: AbortSignal) =>
  api.get<PlaysResponse>(`/api/plays${qs(query)}`, signal);

export const getPlay = <V = unknown>(playId: string, signal?: AbortSignal) =>
  api.get<PlayDetailResponse<V>>(`/api/plays/${seg(playId)}`, signal);

// ---------- cards ----------

export const listCards = (query: { status?: CardStatus; cursor?: string | null; limit?: number } = {}, signal?: AbortSignal) =>
  api.get<CardsResponse>(`/api/cards${qs(query)}`, signal);

export const getCardSummary = (signal?: AbortSignal) => api.get<CardSummaryResponse>('/api/cards/summary', signal);

/** Sell back the given cards (or every sellable card with { all: true }). Already sold / expired ids are skipped. */
export const sellCards = (req: SellRequest) => api.post<SellResponse>('/api/cards/sell', req);

export const keepCards = (ids: string[]) => api.post<CardsResponse>('/api/cards/keep', { ids } satisfies KeepRequest);

// ---------- fairness ----------

export const getFairness = (signal?: AbortSignal) => api.get<FairnessResponse>('/api/fairness', signal);

export const setClientSeed = (clientSeed: string) => api.post<FairnessResponse>('/api/fairness/client-seed', { clientSeed });

export const rotateSeeds = () => api.post<FairnessResponse>('/api/fairness/rotate');

// ---------- wallet (test credits) & feed ----------

/** Testnet only: +100.00 every 60 minutes. COOLDOWN errors carry body.nextClaimAt. */
export const claimFaucet = () => api.post<FaucetResponse>('/api/wallet/faucet');

export const getLedger = (cursor?: string | null, signal?: AbortSignal) =>
  api.get<LedgerResponse>(`/api/wallet/ledger${qs({ cursor })}`, signal);

export const getWinFeed = (signal?: AbortSignal) => api.get<WinFeedResponse>('/api/feed/wins', signal);

// ---------- responsible play ----------

export const getPlayLimits = (signal?: AbortSignal) => api.get<PlayLimitsResponse>('/api/limits', signal);

export const confirmAdult = () => api.post<PlayLimitsResponse>('/api/limits/adult');

/** Lower limits apply at once; higher or removed ones after 24 hours (see pending). */
export const setPlayLimits = (req: SetPlayLimitsRequest) => api.post<PlayLimitsResponse>('/api/limits', req);

/** Break or self-exclusion: can't be shortened or ended early. */
export const pauseSelf = (req: PauseSelfRequest) => api.post<PlayLimitsResponse>('/api/limits/pause', req);

// ---------- money (on-chain deposits and withdrawals; config.money must be set) ----------
// 403 FORBIDDEN = this account may not use money (guest, or not on the allow list).

/** Deposits, deposits still being checked and withdrawals of this account. Also re-checks its pending deposits. */
export const getMoney = (signal?: AbortSignal) => api.get<MoneyResponse>('/api/wallet/money', signal);

/** Call right after the wallet sent the deposit transfer on `chainId` (default the main network); `pending` = ask getMoney() again in a few seconds. */
export const reportDeposit = (txHash: string, chainId?: number) =>
  api.post<DepositReportResponse>('/api/wallet/deposits', { txHash, chainId } satisfies DepositReportRequest);

/**
 * Pays `amount` (USDT, 2 decimals) of `token` on `chainId` (default the main network) to `toAddress` (the account's own
 * wallet or a usable saved address of that network; wallet accounts may omit it = own wallet).
 * 402 INSUFFICIENT_FUNDS, 400 LIMIT (also: deposits not played through yet).
 */
export const requestWithdrawal = (req: WithdrawRequest) => api.post<WithdrawResponse>('/api/wallet/withdrawals', req);

/** Only while the withdrawal is review or queued; the amount goes back to the balance. */
export const cancelWithdrawal = (id: string) => api.post<WithdrawResponse>(`/api/wallet/withdrawals/${seg(id)}/cancel`);

/** Saves a withdrawal address on req.chainId (default the main network); it becomes usable after config.money.withdrawAddressDelayMinutes. */
export const addWithdrawAddress = (req: AddWithdrawAddressRequest) =>
  api.post<WithdrawAddressesResponse>('/api/wallet/withdraw-addresses', req);

/** Removes a saved withdrawal address of that network (not the signed-in wallet itself). */
export const removeWithdrawAddress = (address: string, chainId?: number) =>
  api.post<WithdrawAddressesResponse>('/api/wallet/withdraw-addresses/remove', { address, chainId } satisfies RemoveWithdrawAddressRequest);

// ---------- operator ----------

export const getAdminReport = (adminKey: string) =>
  api.get<AdminReportResponse>('/api/admin/report', undefined, { 'x-admin-key': adminKey });

export const setAdminPaused = (adminKey: string, paused: boolean) =>
  api.post<OkResponse & { paused: boolean }>('/api/admin/pause', { paused }, undefined, { 'x-admin-key': adminKey });
