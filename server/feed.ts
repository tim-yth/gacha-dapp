// Public win feed: recent settled rounds with mult ≥ 5 or payout ≥ 50 (flagged at settlement).
//
// TESTNET ONLY — showcase wins. On the testnet the feed also carries simulated big wins so the
// lobby looks lively while real traffic is thin. This is a demo effect for the test network only:
// `winFeed` checks `isTestnet(env)` (derived from MODE alone, no separate switch) and on the main
// network (MODE=mainnet) the simulation code below never runs — only real rounds are returned.
//
// Simulated wins are deterministic: time is cut into fixed windows; each window seeds its own
// pseudo-random generator, so every visitor sees the same list at the same moment and new
// entries appear smoothly (one every 1–3 s). Games, stakes and multipliers follow each game's
// real pay tables (shared/games/*), payout = stake × multiplier floored to the cent, and they
// pass the same feed rule as real wins (mult ≥ 5 or payout ≥ 50). Names use the same formats as
// real players. Real wins are always included and everything is sorted by time.
import type { WinFeedItem, WinFeedResponse } from '../shared/api-types';
import type { GameId } from '../shared/catalog';
import { payoutCents } from '../shared/engine';
import { ANDAR_BAHAR_PAY } from '../shared/games/andarbahar';
import { BACCARAT_PAY } from '../shared/games/baccarat';
import { BARS_OUT } from '../shared/games/bars';
import { chickenMultipliers, CHICKEN_DIFFICULTIES } from '../shared/games/chicken';
import { CRASH_TARGET_MAX } from '../shared/games/crash';
import { diceMultiplier } from '../shared/games/dice';
import { DIAMOND_PAY } from '../shared/games/diamonds';
import { DRAGON_TIGER_PAY } from '../shared/games/dragontiger';
import { FLIP_MULT } from '../shared/games/flip';
import { HILO_MAX_MULT } from '../shared/games/hilo';
import { KENO_PAY } from '../shared/games/keno';
import { minesMultiplier } from '../shared/games/mines';
import { plinkoTable } from '../shared/games/plinko';
import type { PlinkoRisk, PlinkoRows } from '../shared/games/plinko';
import { RED_DOG_TABLE } from '../shared/games/reddog';
import { RPS_LADDER } from '../shared/games/rps';
import { SICBO_BIG_SMALL_PAY, SICBO_TOTAL_PAY, SICBO_TRIPLE_PAY } from '../shared/games/sicbo';
import { SLOT_PAY } from '../shared/games/slot';
import { towerMultiplier, TOWER_FLOORS } from '../shared/games/tower';
import { VIDEO_POKER_PAYTABLE } from '../shared/games/videopoker';
import { WHEEL_ODDS } from '../shared/games/wheel';
import { isTestnet, maxPayoutCents } from './config';
import type { C } from './env';
import { displayName, requestLang } from './i18n';
import { usdt } from './util';

interface Win {
  game: GameId;
  name: string;
  stakeCents: number;
  mult: number;
  payoutCents: number;
  at: number;
}

export async function winFeed(c: C): Promise<WinFeedResponse> {
  const { results } = await c.env.DB.prepare(
    `SELECT p.game, a.display_name, p.stake_cents, p.mult, p.payout_cents, p.settled_at
     FROM plays p JOIN accounts a ON a.id = p.account_id
     WHERE p.feed = 1 ORDER BY p.settled_at DESC LIMIT 20`,
  ).all<{ game: GameId; display_name: string; stake_cents: number; mult: number; payout_cents: number; settled_at: number }>();
  let wins: Win[] = results.map((r) => ({
    game: r.game,
    name: r.display_name,
    stakeCents: r.stake_cents,
    mult: r.mult,
    payoutCents: r.payout_cents,
    at: r.settled_at,
  }));
  // Hard gate: simulated wins exist on the testnet only (see the note at the top of this file).
  if (isTestnet(c.env)) {
    const taken = new Set(wins.map((w) => w.name));
    const simulated = simulatedWins(c.var.deps.now(), SIM_COUNT, maxPayoutCents(c.env)).filter((w) => !taken.has(w.name));
    wins = [...wins, ...simulated].sort((a, b) => b.at - a.at);
  }
  const lang = requestLang(c);
  return {
    ok: true,
    wins: wins.map(
      (w): WinFeedItem => ({
        game: w.game,
        displayName: displayName(lang, w.name),
        stake: usdt(w.stakeCents),
        mult: w.mult,
        payout: usdt(w.payoutCents),
        at: w.at,
      }),
    ),
  };
}

// ---------------- testnet showcase wins (never used on mainnet) ----------------

/** How many simulated wins go into one response (about the last minute). */
const SIM_COUNT = 30;
/** Each window of this length is generated from its own seed. */
const SIM_WINDOW_MS = 60_000;
/** Gap between two simulated wins. */
const SIM_GAP_MS = [1_000, 3_000] as const;
const SIM_SEED = 0x5eed_b0e7;

type Rng = () => number;

/** Small seeded generator (mulberry32): same seed, same sequence, on every server. */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: Rng, options: readonly (readonly [T, number])[]): T {
  let total = 0;
  for (const [, w] of options) total += w;
  let x = r() * total;
  for (const [v, w] of options) {
    x -= w;
    if (x < 0) return v;
  }
  return options[options.length - 1][0];
}

const between = (r: Rng, lo: number, hi: number) => lo + r() * (hi - lo);
const cents = (x: number) => Math.round(x * 100) / 100;
/** Bigger multipliers are rarer: weight ∝ mult^-k (only real wins, mult > 1). */
const tail = (mults: readonly number[], k = 0.8) => mults.filter((m) => m > 1).map((m) => [m, Math.pow(m, -k)] as const);
/** A target or cash-out typed by a player: log-uniform between lo and hi, to the cent. */
const typed = (r: Rng, lo: number, hi: number) => cents(Math.exp(between(r, Math.log(lo), Math.log(hi))));

/** Popularity of each game in the showcase (every game appears). */
const GAME_WEIGHT: Record<GameId, number> = {
  crash: 10, limbo: 8, dice: 8, mines: 8, plinko: 8, blackjack: 7, slot: 7,
  keno: 5, roulette: 5, baccarat: 5, flip: 4, tower: 4, chicken: 4, hilo: 4, wheel: 4,
  rps: 3, bars: 3, slide: 3, pump: 3, sicbo: 3, diamonds: 3, dragontiger: 3, videopoker: 3,
  andarbahar: 2, reddog: 2,
};
const GAMES_WEIGHTED = Object.entries(GAME_WEIGHT) as [GameId, number][];

/** A winning multiplier each game can actually pay (from its pay table / formula). */
const MULT: Record<GameId, (r: Rng) => number> = {
  blackjack: (r) => pick(r, [[2, 8], [2.5, 2]]),
  crash: (r) => (r() < 0.5 ? pick(r, tail([2, 3, 5, 10, 15, CRASH_TARGET_MAX])) : typed(r, 1.5, CRASH_TARGET_MAX)),
  dice: (r) => diceMultiplier(pick(r, [[10, 2], [15, 1], [20, 2], [25, 2], [33, 2], [40, 1], [49, 3], [50, 3], [66, 1], [75, 1]])),
  mines: (r) => {
    const mines = pick(r, [[3, 4], [5, 3], [10, 2]]);
    return minesMultiplier(mines, pick(r, [[3, 3], [4, 3], [5, 3], [6, 2], [7, 1], [8, 1]].filter(([k]) => mines < 10 || k <= 6) as [number, number][]));
  },
  plinko: (r) => {
    const rows = pick<PlinkoRows>(r, [[8, 3], [12, 3], [16, 4]]);
    const risk = pick<PlinkoRisk>(r, [['low', 1], ['med', 2], ['high', 3]]);
    return pick(r, tail(plinkoTable(rows, risk)));
  },
  flip: () => FLIP_MULT,
  limbo: (r) => (r() < 0.6 ? pick(r, tail([2, 3, 5, 10, 20, 50, 100, 250, 500, 1000, 5000, 10000])) : typed(r, 2, 1000)),
  slide: (r) => pick(r, tail([1.5, 2, 3, 5, 7.5, 10])),
  pump: (r) => pick(r, tail([1.5, 2, 3, 5, 8, 10])),
  hilo: (r) => typed(r, 1.8, HILO_MAX_MULT),
  chicken: (r) => {
    const table = chickenMultipliers(pick(r, CHICKEN_DIFFICULTIES.map((d) => [d.id, 1] as const)));
    return table[pick(r, [[2, 5], [3, 4], [4, 3], [5, 2], [6, 1], [7, 0.6], [8, 0.4]].filter(([k]) => k < table.length) as [number, number][])];
  },
  tower: (r) => towerMultiplier(pick(r, [[3, 4], [4, 4], [5, 3], [6, 2], [7, 1], [8, 0.6], [TOWER_FLOORS, 0.4]])),
  rps: (r) => RPS_LADDER[pick(r, [[1, 3], [2, 4], [3, 4], [4, 2], [5, 1], [6, 0.5], [7, 0.2], [8, 0.1]])],
  bars: (r) => pick(r, tail(BARS_OUT.map((b) => b.mult))),
  wheel: (r) => pick(r, tail(WHEEL_ODDS.map((o) => o.mult))),
  andarbahar: (r) => pick(r, [[ANDAR_BAHAR_PAY.andar, 1], [ANDAR_BAHAR_PAY.bahar, 1]]),
  dragontiger: (r) => pick(r, [[DRAGON_TIGER_PAY.dragon, 5], [DRAGON_TIGER_PAY.tiger, 5], [DRAGON_TIGER_PAY.tie, 1]]),
  baccarat: (r) => pick(r, [[BACCARAT_PAY.player, 5], [BACCARAT_PAY.banker, 5], [BACCARAT_PAY.tie, 1.5]]),
  reddog: (r) => pick(r, tail(RED_DOG_TABLE.map((x) => x.mult))),
  sicbo: (r) => pick(r, [[SICBO_BIG_SMALL_PAY, 6], ...tail(Object.values(SICBO_TOTAL_PAY)), [SICBO_TRIPLE_PAY, 0.3]]),
  keno: (r) => pick(r, tail(Object.values(KENO_PAY), 1.2)),
  diamonds: (r) => pick(r, tail(Object.values(DIAMOND_PAY))),
  roulette: (r) => pick(r, [[2, 6], [3, 3], [36, 1]]),
  videopoker: (r) => pick(r, tail(VIDEO_POKER_PAYTABLE.map((p) => p.mult), 1.1)),
  slot: (r) => {
    const lines = pick(r, [[1, 5], [2, 3], [3, 1.5], [4, 0.5]]);
    let m = 0;
    for (let i = 0; i < lines; i++) m += pick(r, tail(SLOT_PAY.flat(), 1));
    return cents(m);
  },
};

/** Stakes players like to type (cents). */
const ROUND_STAKES = [10, 20, 50, 100, 200, 250, 300, 500, 1000, 1500, 2000, 2500, 3000, 5000, 7500, 10000, 15000, 20000, 25000, 50000, 100000];

/** Mostly small stakes, now and then a big one (cents, 0.10–1,000.00). */
function stakeCents(r: Rng): number {
  const [lo, hi] = pick(r, [[[10, 1000], 62], [[1000, 5000], 24], [[5000, 20000], 11], [[20000, 100000], 3]] as const);
  if (r() < 0.7) {
    const round = ROUND_STAKES.filter((n) => n >= lo && n <= hi);
    return round[Math.floor(r() * round.length)];
  }
  return Math.max(lo, Math.round(between(r, lo, hi) / 10) * 10);
}

/** Same formats as real names: 訪客 NNNN, 玩家 NNNN or a shortened wallet address. */
function simName(r: Rng): string {
  const kind = r();
  if (kind < 0.5) return `訪客 ${1000 + Math.floor(r() * 9000)}`;
  if (kind < 0.68) return `玩家 ${1000 + Math.floor(r() * 9000)}`;
  let hex = '';
  for (let i = 0; i < 8; i++) {
    const ch = '0123456789abcdef'[Math.floor(r() * 16)];
    hex += r() < 0.5 ? ch.toUpperCase() : ch;
  }
  return `0x${hex.slice(0, 4)}…${hex.slice(4)}`;
}

function simWin(r: Rng, at: number, capCents: number): Win {
  const game = pick(r, GAMES_WEIGHTED);
  let mult = MULT[game](r);
  // Tiny wins (e.g. 1.06x on the easiest road) don't read as big wins: roll again.
  for (let i = 0; i < 4 && mult < 1.5; i++) mult = MULT[game](r);
  // Lean towards eye-catching multipliers (low ones still show up, with bigger stakes).
  if (mult < 3 && r() < 0.5) mult = Math.max(mult, MULT[game](r));
  const name = simName(r);
  let stake = stakeCents(r);
  // Same rule as real feed entries: mult ≥ 5 or payout ≥ 50.00 — small multipliers need bigger stakes.
  if (mult < 5 && payoutCents(stake, mult) < 5000) {
    const need = Math.ceil(5000 / mult);
    const options = ROUND_STAKES.filter((n) => n >= need && n <= 100000);
    stake = r() < 0.75 ? pick(r, options.map((n, i) => [n, 1 / (i + 1)] as const)) : Math.min(100000, Math.ceil((need * between(r, 1, 2.5)) / 100) * 100);
    if (payoutCents(stake, mult) < 5000) stake = Math.min(100000, Math.ceil(need / 100) * 100 + 100);
  }
  if (payoutCents(stake, mult) > capCents) stake = Math.max(10, Math.floor(capCents / mult / 10) * 10);
  return { game, name, stakeCents: stake, mult, payoutCents: payoutCents(stake, mult), at };
}

/** Every simulated win of one time window, oldest first. */
function windowWins(w: number, capCents: number): Win[] {
  const r = seeded(Math.imul(w ^ SIM_SEED, 0x9e3779b1) ^ (w >>> 13));
  const gap = () => Math.round(between(r, SIM_GAP_MS[0], SIM_GAP_MS[1]));
  const start = w * SIM_WINDOW_MS;
  const end = start + SIM_WINDOW_MS;
  const out: Win[] = [];
  for (let at = start + gap(); at < end; at += gap()) out.push(simWin(r, at, capCents));
  return out;
}

/** The latest `count` simulated wins at or before `now`, newest first. Testnet only. */
function simulatedWins(now: number, count: number, capCents: number): Win[] {
  const out: Win[] = [];
  const current = Math.floor(now / SIM_WINDOW_MS);
  for (let w = current; w >= current - 3 && out.length < count; w--) {
    const list = windowWins(w, capCents);
    for (let i = list.length - 1; i >= 0 && out.length < count; i--) if (list[i].at <= now) out.push(list[i]);
  }
  return out;
}
