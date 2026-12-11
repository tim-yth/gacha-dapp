// Operator dashboard (/admin) ↔ /api/admin/* read endpoints. Every route needs the
// header x-admin-key; money is USDT with 2 decimals, times are epoch ms.
import type { GameId } from './catalog';

export type AdminRange = '24h' | '7d' | '30d' | 'all';
export const ADMIN_RANGES: readonly AdminRange[] = ['24h', '7d', '30d', 'all'];
export type AdminBucket = 'hour' | 'day';

/** Big wins on the live feed: multiplier at least this, or payout at least this many USDT. */
export const BIG_WIN = { mult: 50, payout: 100 } as const;

// ---------- GET /api/admin/overview?range= ----------

export interface AdminHotWallet {
  address: string;
  /** Sum of the stablecoins (USDT, USDC…) it holds; null when the chain can't be read. */
  usd: number | null;
  /** Raw balances by symbol (BNB included), as decimal strings. */
  tokens: Record<string, string>;
  error: string | null;
}

export interface AdminOverviewResponse {
  ok: true;
  generatedAt: number;
  range: AdminRange;
  /** Start of the range (null = everything). */
  since: number | null;
  mode: 'testnet' | 'mainnet';
  paused: boolean;
  pausedAt: number | null;
  players: { new: number; active: number; total: number };
  rounds: { settled: number; open: number };
  /** Staked on settled rounds in the range. */
  stake: number;
  /** Buyback value of the cards those rounds paid out. */
  payout: number;
  /** stake − payout. */
  net: number;
  rtp: number | null;
  /** Right now (not range bound). wallets = accounts that can withdraw. */
  balances: { total: number; wallets: number; guests: number };
  unsoldCards: { count: number; total: number; wallets: number };
  pendingWithdrawals: { count: number; total: number };
  /** null when deposits and withdrawals are off. */
  money: null | { hot: AdminHotWallet | null; deposited: number; withdrawn: number };
  /** hot wallet USD ÷ owed; owed = wallet balances + pending withdrawals + wallet accounts' unsold cards. */
  safety: { owed: number; reserve: number | null; ratio: number | null };
}

// ---------- GET /api/admin/series?range=&bucket= ----------

export interface AdminSeriesPoint {
  /** Bucket start (Asia/Taipei hour or day). */
  t: number;
  rounds: number;
  stake: number;
  payout: number;
  net: number;
}

export interface AdminSeriesResponse {
  ok: true;
  range: AdminRange;
  bucket: AdminBucket;
  points: AdminSeriesPoint[];
}

// ---------- GET /api/admin/games?range= ----------

/** few = not enough rounds to judge; high / low = more than 3 standard errors above / below the label. */
export type AdminRtpFlag = 'ok' | 'few' | 'high' | 'low';

export interface AdminGameRow {
  game: GameId;
  rounds: number;
  players: number;
  stake: number;
  payout: number;
  net: number;
  rtp: number | null;
  /** RTP the game shows players (shared/catalog.ts). */
  labelRtp: number;
  /** Standard error of rtp (null under 2 rounds). */
  se: number | null;
  flag: AdminRtpFlag;
  maxPayout: number;
  maxMult: number | null;
}

export interface AdminGamesResponse {
  ok: true;
  range: AdminRange;
  /** Rounds a game needs before its RTP is judged. */
  minRounds: number;
  games: AdminGameRow[];
}

// ---------- GET /api/admin/players?sort=&q=&cursor= ----------

export type AdminPlayerSort = 'wagered' | 'net' | 'recent' | 'new';
export const ADMIN_PLAYER_SORTS: readonly AdminPlayerSort[] = ['wagered', 'net', 'recent', 'new'];

export interface AdminPlayerRow {
  id: string;
  kind: 'guest' | 'wallet';
  name: string;
  address: string | null;
  balance: number;
  wagered: number;
  /** Credited by sell-backs. */
  returned: number;
  /** returned − wagered (the player's result; negative = the platform won). */
  net: number;
  plays: number;
  wins: number;
  country: string | null;
  createdAt: number;
  lastPlayAt: number | null;
  /** Taking a break or self-excluded right now. */
  pause: 'break' | 'exclude' | null;
}

export interface AdminPlayersResponse {
  ok: true;
  sort: AdminPlayerSort;
  q: string | null;
  players: AdminPlayerRow[];
  nextCursor: string | null;
}

// ---------- GET /api/admin/plays?filter=&game=&cursor= ----------

export interface AdminPlayRow {
  id: string;
  accountId: string;
  player: string;
  game: GameId;
  stake: number;
  payout: number | null;
  mult: number | null;
  status: 'active' | 'settled';
  summary: string | null;
  startedAt: number;
  settledAt: number | null;
  big: boolean;
}

export interface AdminPlaysResponse {
  ok: true;
  filter: 'all' | 'big';
  plays: AdminPlayRow[];
  nextCursor: string | null;
}

// ---------- GET /api/admin/players/:id ----------

export interface AdminLimits {
  adultAt: number | null;
  /** Limits in force (USDT, null = none). */
  wagerDay: number | null;
  wagerWeek: number | null;
  lossDay: number | null;
  lossWeek: number | null;
  /** Raised or removed limits waiting for their 24 hours. */
  pending: { at: number; wagerDay?: number | null; wagerWeek?: number | null; lossDay?: number | null; lossWeek?: number | null } | null;
  pause: { kind: 'break' | 'exclude'; until: number; forever: boolean } | null;
  reminderMinutes: number;
}

export interface AdminLedgerRow {
  id: string;
  kind: string;
  amount: number;
  balanceAfter: number;
  ref: string | null;
  createdAt: number;
}

export interface AdminDepositRow {
  id: string;
  token: string;
  amount: number;
  from: string;
  txHash: string;
  status: string;
  createdAt: number;
}

export interface AdminWithdrawalRow {
  id: string;
  accountId: string;
  token: string;
  amount: number;
  toAddress: string;
  status: string;
  reason: string | null;
  txHash: string | null;
  createdAt: number;
}

export interface AdminPlayerDetailResponse {
  ok: true;
  player: AdminPlayerRow;
  cards: { unsold: number; unsoldTotal: number; sold: number; soldTotal: number; kept: number };
  /** Staked and lost (stake − payout) in the last 24 hours and 7 days. */
  recent: { wagerDay: number; lossDay: number; wagerWeek: number; lossWeek: number };
  limits: AdminLimits | null;
  money: { deposited: number; withdrawn: number; pending: number };
  plays: AdminPlayRow[];
  ledger: AdminLedgerRow[];
  deposits: AdminDepositRow[];
  withdrawals: AdminWithdrawalRow[];
  explorer: string | null;
}

// ---------- GET /api/admin/system ----------

export interface AdminAnchorRow {
  id: string;
  count: number;
  status: 'signed' | 'sent' | 'done' | 'failed';
  reason: string | null;
  txHash: string;
  txUrl: string | null;
  createdAt: number;
  doneAt: number | null;
}

export interface AdminAuditRow {
  id: number;
  actor: string;
  action: string;
  detail: unknown;
  ip: string | null;
  createdAt: number;
}

export interface AdminSystemResponse {
  ok: true;
  generatedAt: number;
  anchor: {
    on: boolean;
    chainName: string | null;
    intervalMinutes: number | null;
    contract: string | null;
    contractUrl: string | null;
    /** Records not in a batch yet, and when the oldest of them was made. */
    waiting: { seeds: number; rounds: number; oldestAt: number | null };
    recent: AdminAnchorRow[];
  };
  responsible: { adults: number; withLimits: number; onBreak: number; excluded: number; excludedForever: number; pendingChanges: number };
  audit: AdminAuditRow[];
  auditNextCursor: number | null;
}

// ---------- GET /api/admin/money (server/money/report.ts) ----------

export interface AdminMoneyResponse {
  ok: true;
  chain: { id: number; name: string; explorer: string };
  totals: { deposited: number; withdrawn: number; owed: number; walletBalances: number };
  wallets: {
    deposit: { address: string; balances: Record<string, string> };
    hot: { address: string; balances: Record<string, string> } | null;
  };
  waiting: AdminWithdrawalRow[];
  inflight: AdminWithdrawalRow[];
  recent: AdminWithdrawalRow[];
  unmatchedDeposits: { id: string; token: string; from: string; txHash: string; amount: number; createdAt: number }[];
}
