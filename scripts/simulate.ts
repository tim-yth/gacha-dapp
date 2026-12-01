// RTP check for every game engine (`npm run simulate`). Runs each module's exported
// `rtpCases` (RtpCase in shared/engine.ts) and prints RTP = Σ payout ÷ Σ stake per case
// (payoutMult ÷ stakeUnits summed over rounds, so blackjack doubles count their stake).
// Exit code 1 when a case is clearly above 1.00 (RTP − 3 standard errors > 1.00), when a
// documented `expected` is above 1.00, or when a case throws.
//
//   npm run simulate                  all games, each case's own `rounds` (default 200,000)
//   npm run simulate -- dice crash    only these games
//   ROUNDS=20000 npm run simulate     quick pass (overrides every case's rounds)
//
// Plain Node (≥ 22.18 strips TypeScript types). shared/ uses extensionless relative
// imports (bundler style), so a resolve hook retries them with `.ts`. Cases run in
// parallel worker threads (THREADS=n to change).
import { registerHooks } from 'node:module';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (/^\.{1,2}\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw e;
    }
  },
});

interface Task { game: string; index: number }
interface Result {
  game: string;
  index: number;
  label: string;
  rounds: number;
  rtp: number;
  se: number;
  expected: number | null;
  error: string | null;
  ms: number;
}
interface CaseLike {
  label: string;
  params: unknown;
  policy?: (view: unknown, stepIndex: number) => unknown;
  expected?: number;
  rounds?: number;
}
interface EngineLike {
  parseParams(raw: unknown): unknown;
  parseAction?(raw: unknown): unknown;
  start(rng: unknown, params: unknown): StepLike;
  act?(rng: unknown, state: unknown, action: unknown): StepLike;
}
interface StepLike { state: unknown; view: unknown; stakeUnits: number; done: boolean; outcome?: { payoutMult: number } }
interface GameModule { engine: EngineLike; rtpCases?: CaseLike[] }

const DEFAULT_ROUNDS = 200_000;
const MAX_STEPS = 1_000;
const SERVER_SEED = 'starbox-simulate';

const loadGame = (game: string) => import(`../shared/games/${game}.ts`) as Promise<GameModule>;

async function runCase(task: Task): Promise<Result> {
  const t0 = performance.now();
  const { createRng } = await import('../shared/fair.ts');
  const { engine, rtpCases } = await loadGame(task.game);
  const c = rtpCases![task.index];
  const rounds = Number(process.env.ROUNDS) > 0 ? Math.floor(Number(process.env.ROUNDS)) : (c.rounds ?? DEFAULT_ROUNDS);
  const base = { game: task.game, index: task.index, label: c.label, rounds, expected: c.expected ?? null };
  try {
    const params = engine.parseParams(c.params);
    // Ratio estimator Σx ÷ Σy with a delta-method standard error.
    let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < rounds; i++) {
      const rng = createRng(SERVER_SEED, `${task.game}:${c.label}`, i);
      let step = engine.start(rng, params);
      for (let k = 0; !step.done; k++) {
        if (k >= MAX_STEPS) throw new Error(`no result after ${MAX_STEPS} steps`);
        if (!c.policy || !engine.act || !engine.parseAction) throw new Error('multi-step case without a policy');
        step = engine.act(rng, step.state, engine.parseAction(c.policy(step.view, k)));
      }
      const x = step.outcome!.payoutMult;
      const y = step.stakeUnits;
      if (!Number.isFinite(x) || !Number.isFinite(y) || y <= 0) throw new Error(`bad outcome (payoutMult ${x}, stakeUnits ${y})`);
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
      syy += y * y;
    }
    const rtp = sx / sy;
    const se = Math.sqrt(Math.max(0, sxx - 2 * rtp * sxy + rtp * rtp * syy)) / sy;
    return { ...base, rtp, se, error: null, ms: performance.now() - t0 };
  } catch (e) {
    return { ...base, rtp: NaN, se: NaN, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 };
  }
}

// ---------- worker ----------

if (!isMainThread) {
  parentPort!.on('message', async (task: Task | null) => {
    if (task === null) process.exit(0);
    parentPort!.postMessage(await runCase(task));
  });
  parentPort!.postMessage('ready');
}

// ---------- main ----------

function width(s: string): number {
  let w = 0;
  for (const ch of s) w += /[⺀-￯]/.test(ch) ? 2 : 1;
  return w;
}
const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - width(s)));
const padStart = (s: string, n: number) => ' '.repeat(Math.max(0, n - width(s))) + s;
const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(2)}%` : '—');

function verdict(r: Result): string | null {
  if (r.error) return `錯誤：${r.error}`;
  if (r.expected !== null && r.expected > 1) return '文件 RTP 超過 100%';
  if (r.rtp - 3 * r.se > 1) return '模擬 RTP 明顯超過 100%';
  return null;
}

async function main(): Promise<void> {
  const started = performance.now();
  const { GAME_IDS, GAME_BY_ID } = await import('../shared/catalog.ts');
  const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  const unknown = wanted.filter((g) => !(GAME_IDS as readonly string[]).includes(g));
  if (unknown.length) {
    console.error(`沒有這些遊戲：${unknown.join(', ')}`);
    process.exit(2);
  }
  const games = wanted.length ? wanted : [...GAME_IDS];
  const tasks: Task[] = [];
  const skipped: string[] = [];
  for (const game of games) {
    const mod = await loadGame(game);
    let placeholder = false;
    try {
      mod.engine.parseParams({});
    } catch (e) {
      placeholder = (e as { code?: string }).code === 'NOT_READY';
    }
    if (placeholder) skipped.push(`${game}（引擎還沒完成）`);
    else if (!Array.isArray(mod.rtpCases) || mod.rtpCases.length === 0) skipped.push(`${game}（沒有 rtpCases）`);
    else mod.rtpCases.forEach((_, index) => tasks.push({ game, index }));
  }

  const results: Result[] = [];
  const threads = Math.max(1, Math.min(Number(process.env.THREADS) || availableParallelism(), tasks.length));
  const queue = [...tasks];
  await Promise.all(
    Array.from({ length: tasks.length ? threads : 0 }, () =>
      new Promise<void>((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url));
        const next = () => worker.postMessage(queue.shift() ?? null);
        worker.on('message', (m: Result | 'ready') => {
          if (m !== 'ready') {
            results.push(m);
            process.stderr.write(`  ${m.game} · ${m.label} · ${(m.ms / 1000).toFixed(1)}s\n`);
          }
          next();
        });
        worker.on('error', reject);
        worker.on('exit', () => resolve());
      }),
    ),
  );

  const order = (r: Result) => games.indexOf(r.game) * 1000 + r.index;
  results.sort((a, b) => order(a) - order(b));
  const rows = results.map((r) => [
    `${r.game} ${GAME_BY_ID[r.game as keyof typeof GAME_BY_ID].name}`,
    r.label,
    r.rounds.toLocaleString('en-US'),
    pct(r.rtp),
    Number.isFinite(r.se) ? `±${(3 * r.se * 100).toFixed(2)}` : '—',
    r.expected === null ? '—' : pct(r.expected),
    verdict(r) ?? 'OK',
  ]);
  const head = ['遊戲', '案例', '局數', 'RTP', '3×標準誤', '文件', '結果'];
  const widths = head.map((h, i) => Math.max(width(h), ...rows.map((row) => width(row[i]))));
  const right = new Set([2, 3, 4, 5]);
  const line = (cells: string[]) => cells.map((c, i) => (right.has(i) ? padStart(c, widths[i]) : pad(c, widths[i]))).join('  ');
  console.log(line(head));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of rows) console.log(line(row));
  if (skipped.length) console.log(`\n略過：${skipped.join('、')}`);
  const failed = results.filter((r) => verdict(r) !== null);
  console.log(`\n${results.length} 個案例，${failed.length} 個不通過，用時 ${((performance.now() - started) / 1000).toFixed(1)} 秒。`);
  process.exit(failed.length ? 1 : 0);
}

if (isMainThread) await main();
