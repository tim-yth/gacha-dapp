// Test harness: in-memory D1 (Miniflare) with the real migration, the Hono app
// with injected engines and a fake clock, and a cookie-keeping client.
import { readdirSync, readFileSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { vi } from 'vitest';
import { createApp } from '../server/app';
import type { CrashTiming, Deps, Env } from '../server/env';
import type { GameId } from '../shared/catalog';
import { bad, r2 } from '../shared/engine';
import type { GameEngine } from '../shared/engine';
import { ENGINES } from '../shared/games/index';

// D1 calls cross into workerd; a test file does hundreds of them.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const MIGRATIONS = new URL('../migrations/', import.meta.url);

export function migrationStatements(): string[] {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  const out: string[] = [];
  for (const f of files) {
    const sql = readFileSync(new URL(f, MIGRATIONS), 'utf8')
      .split('\n')
      .map((line) => line.replace(/--.*$/, ''))
      .join('\n');
    for (const s of sql.split(';')) if (s.trim()) out.push(s.trim());
  }
  return out;
}

export async function createDb(): Promise<{ mf: Miniflare; db: D1Database }> {
  const mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response(null, { status: 404 }); } }',
    d1Databases: { DB: 'test-db' },
    // The workerd bundled with miniflare 4 caps the date; D1 behaves the same.
    compatibilityDate: '2026-08-01',
  });
  const db = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const stmt of migrationStatements()) await db.prepare(stmt).run();
  return { mf, db };
}

// ---------- test engines ----------

/** Single-step: pays params.mult exactly (lets tests pick any outcome). */
export const fixedEngine: GameEngine<{ mult: number }, { mult: number }, never, { mult: number; roll: number }> = {
  id: 'dice',
  parseParams(raw) {
    const mult = (raw as { mult?: unknown } | null)?.mult;
    if (typeof mult !== 'number' || !(mult >= 0) || mult > 1e8) bad('倍率不正確。');
    return { mult };
  },
  start(rng, p) {
    const roll = rng.next();
    return { state: p, view: { mult: p.mult, roll }, stakeUnits: 1, done: true, outcome: { payoutMult: p.mult, summary: `固定 ${p.mult}` } };
  },
  maxPayoutMult: (p) => p.mult,
};

/** Coin flip on the real rng: 1.98 on a correct pick. */
export const flipEngine: GameEngine<{ pick: 0 | 1 }, { r: number }, never, { r: number; pick: number }> = {
  id: 'flip',
  parseParams(raw) {
    const pick = (raw as { pick?: unknown } | null)?.pick;
    if (pick !== 0 && pick !== 1) bad('請選正面或反面。');
    return { pick };
  },
  start(rng, p) {
    const r = rng.int(2);
    const win = r === p.pick;
    return { state: { r }, view: { r, pick: p.pick }, stakeUnits: 1, done: true, outcome: { payoutMult: win ? 1.98 : 0, summary: win ? '猜中' : '沒猜中' } };
  },
  maxPayoutMult: () => 1.98,
};

interface HandState { cards: number[]; total: number; units: number }
type HandAction = { type: 'hit' } | { type: 'stand' } | { type: 'double' };

/** Multi-step stand-in for blackjack: hit draws 1–10 (bust over 21), double = 2 units + one card, stand pays 2.00 per unit at ≥ 17. */
export const handEngine: GameEngine<Record<string, never>, HandState, HandAction, { cards: number[]; total: number; units: number; result?: string }> = {
  id: 'blackjack',
  parseParams: () => ({}),
  parseAction(raw) {
    const t = (raw as { type?: unknown } | null)?.type;
    if (t !== 'hit' && t !== 'stand' && t !== 'double') bad('這個動作目前不能用。');
    return { type: t };
  },
  start(rng) {
    const cards = [1 + rng.int(10), 1 + rng.int(10)];
    const s = { cards, total: cards[0] + cards[1], units: 1 };
    return { state: s, view: { ...s }, stakeUnits: 1, done: false };
  },
  act(rng, s, a) {
    const draw = () => {
      const card = 1 + rng.int(10);
      return { cards: [...s.cards, card], total: s.total + card };
    };
    if (a.type === 'hit') {
      const n = { ...s, ...draw() };
      if (n.total > 21) return { state: n, view: { ...n, result: 'bust' }, stakeUnits: n.units, done: true, outcome: { payoutMult: 0, summary: `爆牌 ${n.total}` } };
      return { state: n, view: { ...n }, stakeUnits: n.units, done: false };
    }
    if (a.type === 'double') {
      if (s.units !== 1 || s.cards.length !== 2) bad('現在不能加倍。');
      const n = { ...s, ...draw(), units: 2 };
      const win = n.total <= 21 && n.total >= 17;
      return { state: n, view: { ...n, result: win ? 'win' : 'lose' }, stakeUnits: 2, done: true, outcome: { payoutMult: win ? 4 : 0, summary: `加倍 ${n.total}` } };
    }
    const win = s.total >= 17;
    return { state: s, view: { ...s, result: win ? 'win' : 'lose' }, stakeUnits: s.units, done: true, outcome: { payoutMult: win ? 2 * s.units : 0, summary: `停牌 ${s.total}` } };
  },
  maxPayoutMult: () => 4,
};

// Crash stand-in with the BRIEF §6 contract. mult(t) = 1.0 + t / 1000 (1.00x per second), floored to 2 decimals.
export const crashTiming: CrashTiming = {
  multAt: (ms) => Math.floor(100 + ms / 10) / 100,
  msFor: (mult) => Math.round((mult - 1) * 1000),
};

interface CrashState { crashPoint: number; target: number | null }
type CrashAction = { type: 'cashout'; at: number } | { type: 'end' };

/** params.crash (test only) forces the crash point; otherwise 1.00–10.99 from the rng. */
export const crashEngine: GameEngine<{ target?: number; crash?: number }, CrashState, CrashAction, Record<string, unknown>> = {
  id: 'crash',
  parseParams(raw) {
    const r = (raw ?? {}) as { target?: unknown; crash?: unknown };
    const out: { target?: number; crash?: number } = {};
    if (r.target !== undefined) {
      if (typeof r.target !== 'number' || r.target < 1.01 || r.target > 20) bad('自動領取倍率要在 1.01x 到 20.00x 之間。');
      out.target = r2(r.target);
    }
    if (typeof r.crash === 'number') out.crash = r.crash;
    return out;
  },
  parseAction(raw) {
    const a = raw as { type?: unknown; at?: unknown } | null;
    if (a?.type === 'end') return { type: 'end' };
    if (a?.type === 'cashout' && typeof a.at === 'number') return { type: 'cashout', at: a.at };
    return bad('這個動作目前不能用。');
  },
  start(rng, p) {
    const roll = rng.next();
    const crashPoint = p.crash ?? Math.floor(100 + roll * 1000) / 100;
    const state = { crashPoint, target: p.target ?? null };
    return { state, view: { target: state.target }, stakeUnits: 1, done: false };
  },
  act(_rng, s, a) {
    const done = (payoutMult: number, cashedAt: number | null) => ({
      state: s,
      view: { target: s.target, crashPoint: s.crashPoint, cashedAt },
      stakeUnits: 1,
      done: true,
      outcome: { payoutMult, summary: cashedAt ? `領取 ${cashedAt}x` : `爆在 ${s.crashPoint}x` },
    });
    if (a.type === 'cashout') return a.at < s.crashPoint ? done(a.at, a.at) : done(0, null);
    if (s.target !== null && s.target < s.crashPoint) return done(s.target, s.target);
    return done(0, null);
  },
  maxPayoutMult: (p) => p.target ?? 20,
};

export const TEST_ENGINES: Record<GameId, GameEngine> = {
  ...ENGINES,
  dice: fixedEngine,
  flip: flipEngine,
  blackjack: handEngine,
  crash: crashEngine,
};

// ---------- app + client ----------

export const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);

export interface Harness {
  db: D1Database;
  env: Env;
  clock: { now: number };
  app: ReturnType<typeof createApp>;
  client(ip?: string): TestClient;
  dispose(): Promise<void>;
}

/** `wrapDb`: what the app gets as env.DB instead of the database itself (e.g. test/d1-meter.ts meterD1(db).db);
 *  Harness.db stays the database itself. */
export async function createHarness(
  opts: { env?: Partial<Env>; deps?: Partial<Deps>; wrapDb?: (db: D1Database) => D1Database } = {},
): Promise<Harness> {
  const { mf, db } = await createDb();
  const clock = { now: T0 };
  const app = createApp({
    engines: TEST_ENGINES,
    crash: crashTiming,
    now: () => clock.now,
    sleep: async (ms) => {
      clock.now += ms;
    },
    // Smart-wallet sign-ins never reach a real chain in tests (test/siwe.test.ts passes its own).
    contractSignature: async () => false,
    ...opts.deps,
  });
  const env: Env = { DB: opts.wrapDb ? opts.wrapDb(db) : db, MODE: 'testnet', GEO_BLOCK: 'off', ADMIN_KEY: 'test-admin-key-0123456789', ...opts.env };
  let ipSeq = 0;
  return {
    db,
    env,
    clock,
    app,
    client: (ip) => new TestClient(app, env, ip ?? `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`),
    dispose: () => mf.dispose(),
  };
}

export interface Res<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

export class TestClient {
  cookie = '';
  app: ReturnType<typeof createApp>;
  env: Env;
  ip: string;
  constructor(app: ReturnType<typeof createApp>, env: Env, ip: string) {
    this.app = app;
    this.env = env;
    this.ip = ip;
  }

  async req<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res<T>> {
    const h: Record<string, string> = { 'cf-connecting-ip': this.ip, ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await this.app.request(path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }, this.env);
    const set = res.headers.get('set-cookie');
    if (set) {
      const m = /sb_session=([^;]*)/.exec(set);
      if (m) this.cookie = m[1] ? `sb_session=${m[1]}` : '';
    }
    return { status: res.status, body: (await res.json()) as T, headers: res.headers };
  }

  get<T = any>(path: string, headers?: Record<string, string>) {
    return this.req<T>('GET', path, undefined, headers);
  }

  post<T = any>(path: string, body: unknown = {}, headers?: Record<string, string>) {
    return this.req<T>('POST', path, body, headers);
  }

  /** Guest session with the starting grant, 18+ confirmed (pass adult: false to leave it unconfirmed). */
  async boot({ adult = true }: { adult?: boolean } = {}): Promise<any> {
    const r = await this.post('/api/session');
    if (r.status !== 200) throw new Error(`boot failed: ${JSON.stringify(r.body)}`);
    if (adult) await this.adult();
    return r.body.account;
  }

  /** Confirm 18+ for the signed-in account (guest or wallet). */
  async adult(): Promise<void> {
    const r = await this.post('/api/limits/adult');
    if (r.status !== 200) throw new Error(`adult failed: ${JSON.stringify(r.body)}`);
  }
}

// ---------- invariants ----------

/** Ledger rows sum to the balance, and every row's balance_after chains from the previous one. */
export async function expectLedgerConsistent(db: D1Database, accountId: string): Promise<void> {
  const acct = await db.prepare(`SELECT balance_cents FROM accounts WHERE id = ?`).bind(accountId).first<{ balance_cents: number }>();
  const { results } = await db
    .prepare(`SELECT amount_cents, balance_after_cents FROM ledger WHERE account_id = ? ORDER BY rowid`)
    .bind(accountId)
    .all<{ amount_cents: number; balance_after_cents: number }>();
  let running = 0;
  for (const r of results) {
    running += r.amount_cents;
    if (running !== r.balance_after_cents) throw new Error(`ledger chain broken at ${JSON.stringify(r)} (running ${running})`);
  }
  if (running !== acct?.balance_cents) throw new Error(`ledger sum ${running} ≠ balance ${acct?.balance_cents}`);
}

export async function row<T = any>(db: D1Database, sql: string, ...binds: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...binds).first<T>();
}
