// Rounds: start, act, settlement (card minting), crash timing, lazy settlement and wait.
//
// Money and state changes of a step go out as one D1 batch that starts with a
// compare-and-swap guard (seed nonce for a start, play `steps` for an act), so
// concurrent requests can't double-apply a step, reuse a nonce or overdraw.
import type { RoundResponse } from '../shared/api-types';
import { cardForMult, tierForMult } from '../shared/cards';
import type { GameId } from '../shared/catalog';
import type { GameEngine, Outcome, Step } from '../shared/engine';
import { payoutCents as payoutFor, r2 } from '../shared/engine';
import { createRng } from '../shared/fair';
import { LIMITS, maxPayoutCents } from './config';
import type { CardRow, PlayRow, PlayStateRow, SeedRow } from './db';
import { abortIf, batchFailure, CARD_COLS, ledgerInsert, PLAY_SELECT, PLAY_STATE_SELECT } from './db';
import { roundDto } from './dto';
import type { C, CrashTiming } from './env';
import { fail, MSG, runEngine } from './errors';
import { playGuards } from './limits';
import { activeSeed } from './seeds';
import { centsTimes, newId } from './util';

/** Games that resolve on the server clock (cash out before the end time). */
const TIMED: ReadonlySet<GameId> = new Set<GameId>(['crash']);
/** Optimistic retries when a concurrent request of the same account moved the seed nonce / round first. */
const ATTEMPTS = 12;
const MAX_JSON = 4096;

type Mode = 'player' | 'end';

// ---------- helpers ----------

/** Short random pause before retrying a lost compare-and-swap (spreads out concurrent retries). */
function backoff(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.random() * 4 * (attempt + 1)));
}

function encode(x: unknown): string {
  return JSON.stringify(x ?? null);
}

function floor2(x: number): number {
  return Math.floor(x * 100 + 1e-6) / 100;
}

function checkStep(game: GameId, step: Step): void {
  const ok =
    step && typeof step === 'object' && Number.isFinite(step.stakeUnits) && step.stakeUnits >= 1 &&
    (!step.done || (!!step.outcome && Number.isFinite(step.outcome.payoutMult) && step.outcome.payoutMult >= 0));
  if (!ok) throw new Error(`${game}: engine returned an invalid step`);
}

export function parseAmountCents(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) fail(400, 'BAD_INPUT', '請輸入金額。');
  const cents = Math.round(raw * 100);
  if (Math.abs(raw * 100 - cents) > 1e-6) fail(400, 'BAD_INPUT', '金額最多到小數第 2 位。');
  if (cents < LIMITS.minBetCents) fail(400, 'LIMIT', '每局金額最少 0.10 USDT。');
  if (cents > LIMITS.maxBetCents) fail(400, 'LIMIT', '每局金額最多 1,000.00 USDT。');
  return cents;
}

/** "1,234.50" */
function money(cents: number): string {
  return (cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** amount × the params' highest multiplier must stay within the single-round payout cap. */
function checkMaxPayout(amountCents: number, maxMult: number, capCents: number): void {
  if (payoutFor(amountCents, maxMult) <= capCents) return;
  let allowed = Math.floor(capCents / maxMult);
  while (allowed > 0 && payoutFor(allowed, maxMult) > capCents) allowed--;
  if (allowed >= LIMITS.minBetCents) fail(400, 'LIMIT', '這個玩法單局最高可下 {amount} USDT。', undefined, { amount: money(allowed) });
  fail(400, 'LIMIT', '這個金額的最高回購超過單局上限，請調低金額。');
}

interface Settlement {
  payoutCents: number;
  mult: number;
  summary: string;
  feed: 0 | 1;
  win: 0 | 1;
  card: CardRow;
}

/** payout = amount × payoutMult rounded down to the cent; mult = round(payout ÷ stake, 2); card face and rarity follow mult. */
function settlement(accountId: string, playId: string, game: GameId, amountCents: number, stakeCents: number, outcome: Outcome, now: number): Settlement {
  const payoutCents = payoutFor(amountCents, outcome.payoutMult);
  const mult = stakeCents > 0 ? r2(payoutCents / stakeCents) : 0;
  const escrow = payoutCents > 0;
  return {
    payoutCents,
    mult,
    summary: String(outcome.summary ?? '').slice(0, 200),
    feed: mult >= 5 || payoutCents >= 5000 ? 1 : 0,
    win: payoutCents > stakeCents ? 1 : 0,
    card: {
      id: newId(now),
      account_id: accountId,
      play_id: playId,
      card_id: cardForMult(mult).id,
      rarity: tierForMult(mult),
      game,
      stake_cents: stakeCents,
      mult,
      buyback_cents: payoutCents,
      status: escrow ? 'escrow' : 'kept',
      obtained_at: now,
      expires_at: escrow ? now + LIMITS.buybackMs : null,
      sold_at: null,
    },
  };
}

function cardInsert(db: D1Database, s: Settlement): D1PreparedStatement {
  const k = s.card;
  return db
    .prepare(
      `INSERT INTO cards (id, account_id, play_id, card_id, rarity, game, stake_cents, mult, buyback_cents, status, obtained_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(k.id, k.account_id, k.play_id, k.card_id, k.rarity, k.game, k.stake_cents, k.mult, k.buyback_cents, k.status, k.obtained_at, k.expires_at);
}

/** Takes a stake (round start, double, split). A round that settles in the same batch is counted here too
 *  (plays, wins): one write of the account row instead of two, and D1 bills each. */
function stakeUpdate(db: D1Database, accountId: string, cents: number, settled: Settlement | null): D1PreparedStatement {
  const stats = settled ? `, plays = plays + 1, wins = wins + ?` : '';
  return db
    .prepare(
      `UPDATE accounts SET balance_cents = balance_cents - ?, wagered_cents = wagered_cents + ?,
         wager_due_cents = MAX(0, wager_due_cents - ?)${stats} WHERE id = ? RETURNING balance_cents`,
    )
    .bind(cents, cents, cents, ...(settled ? [settled.win] : []), accountId);
}

/** Counts a round that settles without a stake in its batch. */
function statsUpdate(db: D1Database, s: Settlement): D1PreparedStatement {
  return db.prepare(`UPDATE accounts SET plays = plays + 1, wins = wins + ? WHERE id = ?`).bind(s.win, s.card.account_id);
}

/** A step of an active round. Only the columns that change are set: D1 bills a write for every index whose
 *  columns are set, even to the value they already have (plays_admin, plays_one_active), so a step that
 *  neither raises the stake nor ends the round writes the play row alone. */
function playUpdate(
  db: D1Database, play: PlayStateRow,
  next: { state: string; view: string; actions: string; rngCursor: number; stakeUnits: number; stakeCents: number },
  settled: Settlement | null, now: number,
): D1PreparedStatement {
  const sets = ['state_json = ?', 'view_json = ?', 'actions_json = ?', 'rng_cursor = ?', 'steps = steps + 1'];
  const binds: unknown[] = [next.state, next.view, next.actions, next.rngCursor];
  if (next.stakeUnits !== play.stake_units || next.stakeCents !== play.stake_cents) {
    sets.push('stake_units = ?', 'stake_cents = ?');
    binds.push(next.stakeUnits, next.stakeCents);
  }
  // An active round's payout, mult, summary and settled_at are NULL and feed is 0 (set at start, never changed).
  if (settled) {
    sets.push(`status = 'settled'`, 'payout_cents = ?', 'mult = ?', 'summary = ?', 'feed = ?', 'settled_at = ?');
    binds.push(settled.payoutCents, settled.mult, settled.summary, settled.feed, now);
  }
  return db.prepare(`UPDATE plays SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, play.id);
}

// ---------- crash timing ----------

function crashTiming(c: C): CrashTiming {
  const timing = c.var.deps.crash;
  if (!timing) fail(503, 'NOT_READY', MSG.notReady);
  return timing;
}

function crashPointOf(engine: GameEngine, state: unknown): number {
  const direct = (state as { crashPoint?: unknown } | null)?.crashPoint;
  if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
  // Fallback: the finished view reveals the crash point.
  if (engine.act && engine.parseAction) {
    const end = engine.act(createRng('peek', 'peek', 0), structuredClone(state), engine.parseAction({ type: 'end' }));
    const fromView = (end.view as { crashPoint?: unknown } | null)?.crashPoint;
    if (typeof fromView === 'number' && Number.isFinite(fromView)) return fromView;
  }
  throw new Error('crash engine exposes no crashPoint');
}

/** Server time at which an untouched round resolves: auto cash-out target or crash, whichever comes first. */
function timedEndsAt(c: C, engine: GameEngine, startedAt: number, state: unknown, params: unknown): number {
  const timing = crashTiming(c);
  let ms = timing.msFor(crashPointOf(engine, state));
  const target = (params as { target?: unknown } | null)?.target;
  if (typeof target === 'number' && Number.isFinite(target) && target > 0) ms = Math.min(ms, timing.msFor(target));
  return startedAt + Math.max(0, Math.ceil(ms));
}

/** Cash-out point = min(client's displayed mult, server mult now); after the end time it's { type: 'end' }. */
function crashAction(c: C, play: PlayStateRow, raw: unknown, mode: Mode, now: number): unknown {
  if (mode === 'end' || (play.ends_at !== null && now >= play.ends_at)) return { type: 'end' };
  const r = raw as { type?: unknown; at?: unknown } | null;
  if (!r || typeof r !== 'object' || r.type !== 'cashout') fail(400, 'BAD_INPUT', '這個動作目前不能用。');
  const serverMult = floor2(crashTiming(c).multAt(Math.max(0, now - play.started_at)));
  let at = serverMult;
  if (r.at !== undefined && r.at !== null) {
    if (typeof r.at !== 'number' || !Number.isFinite(r.at) || r.at < 1) fail(400, 'BAD_INPUT', '領取倍率不正確。');
    at = Math.min(floor2(r.at), serverMult);
  }
  return { type: 'cashout', at };
}

// ---------- reads ----------

export async function loadPlay(db: D1Database, accountId: string, playId: string): Promise<PlayRow | null> {
  return db.prepare(`${PLAY_SELECT} WHERE p.id = ? AND p.account_id = ?`).bind(playId, accountId).first<PlayRow>();
}

async function loadPlayState(db: D1Database, accountId: string, playId: string): Promise<PlayStateRow | null> {
  return db.prepare(`${PLAY_STATE_SELECT} WHERE p.id = ? AND p.account_id = ?`).bind(playId, accountId).first<PlayStateRow>();
}

/** Round response for a stored play (current balance, minted card if settled). */
export async function roundFor(c: C, play: PlayRow): Promise<RoundResponse> {
  const db = c.env.DB;
  const [balance, card] = await db.batch([
    db.prepare(`SELECT balance_cents FROM accounts WHERE id = ?`).bind(play.account_id),
    db.prepare(`SELECT ${CARD_COLS} FROM cards WHERE play_id = ?`).bind(play.id),
  ]);
  const balanceCents = (balance.results[0] as { balance_cents: number } | undefined)?.balance_cents ?? 0;
  return roundDto(play, (card.results[0] as CardRow | undefined) ?? null, balanceCents, c.var.deps.now());
}

export async function activeRounds(c: C, accountId: string, game?: GameId): Promise<RoundResponse[]> {
  await settleDue(c, accountId, game);
  const sql = `${PLAY_SELECT} WHERE p.account_id = ? AND p.status = 'active'${game ? ' AND p.game = ?' : ''} ORDER BY p.id DESC`;
  const { results } = await c.env.DB.prepare(sql).bind(...(game ? [accountId, game] : [accountId])).all<PlayRow>();
  return Promise.all(results.map((p) => roundFor(c, p)));
}

/** Settle every time-based round of the account whose end time has passed. */
export async function settleDue(c: C, accountId: string, game?: GameId): Promise<void> {
  const now = c.var.deps.now();
  const sql = `SELECT id FROM plays WHERE account_id = ? AND status = 'active' AND ends_at IS NOT NULL AND ends_at <= ?${game ? ' AND game = ?' : ''}`;
  const { results } = await c.env.DB.prepare(sql).bind(...(game ? [accountId, now, game] : [accountId, now])).all<{ id: string }>();
  for (const row of results) await advanceRound(c, accountId, row.id, null, 'end');
}

// ---------- start ----------

export async function startRound(c: C, accountId: string, game: GameId, body: Record<string, unknown>): Promise<RoundResponse> {
  const db = c.env.DB;
  const deps = c.var.deps;
  const engine = deps.engines[game];
  const amountCents = parseAmountCents(body.amount);
  const rawParams = body.params === undefined ? {} : body.params;
  const paramsJson = encode(rawParams);
  if (paramsJson.length > MAX_JSON) fail(400, 'BAD_INPUT', MSG.badJson);
  const params = runEngine(() => engine.parseParams(rawParams));
  if (engine.isLegacy?.(params)) fail(400, 'BAD_INPUT', '這個牌桌已經換新，請重新整理頁面。');
  const maxMult = runEngine(() => engine.maxPayoutMult(params));
  if (!Number.isFinite(maxMult) || maxMult < 0) throw new Error(`${game}: invalid maxPayoutMult`);
  checkMaxPayout(amountCents, maxMult, maxPayoutCents(c.env));
  const timed = TIMED.has(game);

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (timed) await settleDue(c, accountId, game);
    const active = await db
      .prepare(`${PLAY_SELECT} WHERE p.account_id = ? AND p.game = ? AND p.status = 'active'`)
      .bind(accountId, game)
      .first<PlayRow>();
    if (active) fail(409, 'ROUND_ACTIVE', MSG.roundActive, { round: await roundFor(c, active) });

    const now = deps.now();
    const seed: SeedRow = await activeSeed(db, accountId, now);
    const balanceRow = await db.prepare(`SELECT balance_cents FROM accounts WHERE id = ?`).bind(accountId).first<{ balance_cents: number }>();
    const balanceBefore = balanceRow?.balance_cents ?? 0;
    if (balanceBefore < amountCents) fail(402, 'INSUFFICIENT_FUNDS', MSG.funds);

    const rng = createRng(seed.server_seed, seed.client_seed, seed.nonce);
    const step = runEngine(() => engine.start(rng, params));
    checkStep(game, step);
    const stakeCents = centsTimes(amountCents, step.stakeUnits);
    if (balanceBefore < stakeCents) fail(402, 'INSUFFICIENT_FUNDS', MSG.funds);
    // 18+, the player's own break / self-exclusion and limits (re-checked inside the batch).
    const guards = await playGuards(c, accountId, stakeCents);

    const playId = newId(now);
    const endsAt = timed && !step.done ? timedEndsAt(c, engine, now, step.state, params) : null;
    const settled = step.done ? settlement(accountId, playId, game, amountCents, stakeCents, step.outcome!, now) : null;
    const viewJson = encode(step.view);

    const statements = [
      abortIf(db, `NOT EXISTS (SELECT 1 FROM seeds WHERE id = ? AND status = 'active' AND nonce = ? AND client_seed = ?)`, seed.id, seed.nonce, seed.client_seed),
      ...guards,
      db.prepare(`UPDATE seeds SET nonce = nonce + 1 WHERE id = ?`).bind(seed.id),
      stakeUpdate(db, accountId, stakeCents, settled),
      ledgerInsert(db, accountId, 'bet', -stakeCents, playId, now),
      db
        .prepare(
          `INSERT INTO plays (id, account_id, game, amount_cents, stake_units, stake_cents, params_json, state_json, view_json,
             actions_json, rng_cursor, steps, status, payout_cents, mult, summary, seed_id, client_seed, nonce, ends_at, feed,
             started_at, settled_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          playId, accountId, game, amountCents, step.stakeUnits, stakeCents, paramsJson, encode(step.state), viewJson,
          rng.cursor, settled ? 'settled' : 'active', settled?.payoutCents ?? null, settled?.mult ?? null, settled?.summary ?? null,
          seed.id, seed.client_seed, seed.nonce, endsAt, settled?.feed ?? 0, now, settled ? now : null,
        ),
      ...(settled ? [cardInsert(db, settled)] : []),
    ];
    let results: D1Result[];
    try {
      results = await db.batch(statements);
    } catch (e) {
      const why = batchFailure(e);
      if (why === 'guard' || why === 'seed_nonce' || why === 'round_active') {
        await backoff(attempt);
        continue;
      }
      if (why === 'funds') fail(402, 'INSUFFICIENT_FUNDS', MSG.funds);
      throw e;
    }
    const balanceCents = (results[2 + guards.length].results[0] as { balance_cents: number }).balance_cents;
    const play: PlayRow = {
      id: playId, account_id: accountId, game, amount_cents: amountCents, stake_units: step.stakeUnits, stake_cents: stakeCents,
      params_json: paramsJson, view_json: viewJson, actions_json: '[]', status: settled ? 'settled' : 'active',
      payout_cents: settled?.payoutCents ?? null, mult: settled?.mult ?? null, summary: settled?.summary ?? null,
      seed_id: seed.id, client_seed: seed.client_seed, nonce: seed.nonce, started_at: now, settled_at: settled ? now : null, steps: 0,
      server_seed_hash: seed.server_seed_hash, revealed_seed: null,
    };
    // A crash at 1.00x (or an instant target) is already over.
    if (endsAt !== null && endsAt <= now) return advanceRound(c, accountId, playId, null, 'end');
    return roundDto(play, settled?.card ?? null, balanceCents, now);
  }
  fail(500, 'INTERNAL', MSG.busy);
}

// ---------- act / settle ----------

/** Apply a player action ('player') or resolve a time-based round at its end time ('end').
 *  `expectStep`: the play.steps the player saw; if the round has moved on since (a retried
 *  request whose answer was lost, another tab), refuse instead of acting on a state they never saw. */
export async function advanceRound(c: C, accountId: string, playId: string, raw: unknown, mode: Mode, expectStep?: number): Promise<RoundResponse> {
  const db = c.env.DB;
  const deps = c.var.deps;
  if (mode === 'player' && encode(raw).length > MAX_JSON) fail(400, 'BAD_INPUT', MSG.badJson);

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const play = await loadPlayState(db, accountId, playId);
    if (!play) fail(404, 'NOT_FOUND', MSG.playNotFound);
    const timed = TIMED.has(play.game);
    if (play.status === 'settled') {
      // A late cash-out on a finished time-based round just gets the final result.
      if (mode === 'end' || timed) return roundFor(c, play);
      fail(409, 'ROUND_OVER', MSG.roundOver, { round: await roundFor(c, play) });
    }
    if (mode === 'player' && expectStep !== undefined && play.steps !== expectStep) {
      fail(409, 'ROUND_CHANGED', MSG.roundChanged, { round: await roundFor(c, play) });
    }
    const engine = deps.engines[play.game];
    if (!engine.act || !engine.parseAction) fail(400, 'BAD_INPUT', '這款遊戲沒有其他動作。');
    const now = deps.now();
    let action: unknown = raw;
    if (timed) action = crashAction(c, play, raw, mode, now);
    else if (mode === 'end') return roundFor(c, play);

    const parsed = runEngine(() => engine.parseAction!(action));
    const rng = createRng(play.server_seed, play.client_seed, play.nonce, play.rng_cursor);
    const step = runEngine(() => engine.act!(rng, JSON.parse(play.state_json), parsed));
    checkStep(play.game, step);

    const stakeCents = Math.max(play.stake_cents, centsTimes(play.amount_cents, step.stakeUnits));
    const extra = stakeCents - play.stake_cents;
    // A double or split is a new stake: same checks as a round start. Finishing a round never is.
    const guards = extra > 0 ? await playGuards(c, accountId, extra) : [];
    const settled = step.done ? settlement(accountId, play.id, play.game, play.amount_cents, stakeCents, step.outcome!, now) : null;
    const actionsJson = encode([...(JSON.parse(play.actions_json) as unknown[]), action]);
    const viewJson = encode(step.view);

    const statements = [
      abortIf(db, `NOT EXISTS (SELECT 1 FROM plays WHERE id = ? AND status = 'active' AND steps = ?)`, play.id, play.steps),
      ...guards,
      playUpdate(db, play, { state: encode(step.state), view: viewJson, actions: actionsJson, rngCursor: rng.cursor, stakeUnits: step.stakeUnits, stakeCents }, settled, now),
      ...(extra > 0 ? [stakeUpdate(db, accountId, extra, settled), ledgerInsert(db, accountId, 'bet', -extra, play.id, now)] : []),
      ...(settled ? [...(extra > 0 ? [] : [statsUpdate(db, settled)]), cardInsert(db, settled)] : []),
      db.prepare(`SELECT balance_cents FROM accounts WHERE id = ?`).bind(accountId),
    ];
    let results: D1Result[];
    try {
      results = await db.batch(statements);
    } catch (e) {
      const why = batchFailure(e);
      if (why === 'guard') {
        await backoff(attempt);
        continue;
      }
      if (why === 'funds') fail(402, 'INSUFFICIENT_FUNDS', MSG.funds);
      throw e;
    }
    const balanceCents = (results[results.length - 1].results[0] as { balance_cents: number }).balance_cents;
    const next: PlayRow = {
      ...play,
      steps: play.steps + 1,
      stake_units: step.stakeUnits,
      stake_cents: stakeCents,
      view_json: viewJson,
      actions_json: actionsJson,
      status: settled ? 'settled' : 'active',
      payout_cents: settled?.payoutCents ?? null,
      mult: settled?.mult ?? null,
      summary: settled?.summary ?? null,
      settled_at: settled ? now : null,
    };
    return roundDto(next, settled?.card ?? null, balanceCents, now);
  }
  fail(500, 'INTERNAL', MSG.busy);
}

// ---------- wait (time-based games) ----------

/** Long-poll until the round resolves (or the wait budget runs out — then the still-active round is returned). */
export async function waitRound(c: C, accountId: string, playId: string): Promise<RoundResponse> {
  const db = c.env.DB;
  const deps = c.var.deps;
  const deadline = deps.now() + deps.waitMaxMs;
  for (;;) {
    const row = await db
      .prepare(`SELECT status, ends_at FROM plays WHERE id = ? AND account_id = ?`)
      .bind(playId, accountId)
      .first<{ status: string; ends_at: number | null }>();
    if (!row) fail(404, 'NOT_FOUND', MSG.playNotFound);
    const now = deps.now();
    if (row.status === 'active' && row.ends_at !== null && now >= row.ends_at) return advanceRound(c, accountId, playId, null, 'end');
    if (row.status !== 'active' || row.ends_at === null || now >= deadline) {
      const play = await loadPlay(db, accountId, playId);
      if (!play) fail(404, 'NOT_FOUND', MSG.playNotFound);
      return roundFor(c, play);
    }
    await deps.sleep(Math.max(1, Math.min(row.ends_at - now, deps.waitPollMs, deadline - now)));
  }
}
