// Operator dashboard (/admin) ↔ /api/admin/* read endpoints. Every route needs the
// header x-admin-key; money is USDT with 2 decimals, times are epoch ms.
// Addresses come in their network's own form: 0x… on EVM networks, "T…" on TRON (rows on a network
// money doesn't know keep them as stored).
import type { MoneyFamily } from './api-types';
import type { GameId } from './catalog';

export type AdminRange = '24h' | '7d' | '30d' | 'all';
export const ADMIN_RANGES: readonly AdminRange[] = ['24h', '7d', '30d', 'all'];
export type AdminBucket = 'hour' | 'day';

/** Big wins on the live feed: multiplier at least this, or payout at least this many USDT. */
export const BIG_WIN = { mult: 50, payout: 100 } as const;

// ---------- GET /api/admin/overview?range= ----------

/** A deposit/withdrawal network (server/money/config.ts MONEY_CHAINS). */
export interface AdminChain {
  id: number;
  /** 「BNB Smart Chain 測試網」「Polygon Amoy 測試網」. */
  name: string;
  /** 「BNB Chain」「Polygon」. */
  shortName: string;
  /** 'tron': addresses "T…", Tronscan links. */
  family: MoneyFamily;
  /** Block explorer home page. Links: explorerTx / explorerAddress. */
  explorer: string;
  /** Link templates: {hash} = the 0x transaction hash, {txid} = the same without 0x, {address} = the address as given here. */
  explorerTx: string;
  explorerAddress: string;
  /** The coin its fees are paid in (BNB, POL, ETH, TRX) and its decimals (TRX 6, the others 18). */
  nativeSymbol: string;
  nativeDecimals: number;
  testnet: boolean;
}

/** The withdrawal wallet on one network. */
export interface AdminHotWalletNetwork {
  chainId: number;
  name: string;
  shortName: string;
  /** The wallet's address in this network's form ("T…" on TRON). */
  address: string;
  nativeSymbol: string;
  /** Sum of the stablecoins it holds on this network; null when the network can't be read. */
  usd: number | null;
  /** Raw balances by symbol (the native coin included), as decimal strings. */
  tokens: Record<string, string>;
  error: string | null;
}

export interface AdminHotWallet {
  /** As configured (0x…, the main network's form); each network's own form in `networks`. */
  address: string;
  /** Sum of the stablecoins (USDT, USDC…) it holds on every network that could be read; null when none could. */
  usd: number | null;
  /** The main network's raw balances by symbol (its native coin included), as decimal strings; every network in `networks`. */
  tokens: Record<string, string>;
  /** Set when a network couldn't be read (its stablecoins are then left out of usd). */
  error: string | null;
  /** Every network, the main one first (the same address on each). */
  networks: AdminHotWalletNetwork[];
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
  /** Network it arrived on (AdminPlayerDetailResponse.chains / AdminMoneyResponse.networks). */
  chainId: number;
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
  /** Network it is paid on. */
  chainId: number;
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
  /** Block explorer of the main network (null when deposits and withdrawals are off). */
  explorer: string | null;
  /** The main network (the player's wallet address is on it; a key of `chains`); null when deposits and withdrawals are off. */
  mainChainId: number | null;
  /** Networks by chain id: every one set up now, plus any other the rows above are on (when known). */
  chains: Record<number, AdminChain>;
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

/** A wallet's on-chain balances by symbol (decimal strings, the native coin included); `error` set when they can't be read. */
export interface AdminWalletBalances {
  address: string;
  balances: Record<string, string>;
}

export interface AdminMoneyWallets {
  deposit: AdminWalletBalances;
  hot: AdminWalletBalances | null;
}

export interface AdminMoneyNetwork {
  chain: AdminChain;
  wallets: AdminMoneyWallets;
}

export interface AdminUnmatchedDeposit {
  id: string;
  chainId: number;
  token: string;
  from: string;
  txHash: string;
  amount: number;
  createdAt: number;
}

export interface AdminMoneyResponse {
  ok: true;
  /** The main network (kept for older pages; every network in `networks`). */
  chain: AdminChain;
  /** Across every network. */
  totals: { deposited: number; withdrawn: number; owed: number; walletBalances: number };
  /** The main network's wallets (kept for older pages). */
  wallets: AdminMoneyWallets;
  /** Every network, the main one first, with its wallets' balances (read side by side; one that can't be read has `error` in its balances). */
  networks: AdminMoneyNetwork[];
  waiting: AdminWithdrawalRow[];
  inflight: AdminWithdrawalRow[];
  recent: AdminWithdrawalRow[];
  unmatchedDeposits: AdminUnmatchedDeposit[];
  /** Networks by chain id: every one in `networks`, plus any other the rows above are on (when known). */
  chains: Record<number, AdminChain>;
}
