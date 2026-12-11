// Responsible play (server/limits.ts): 18+ confirmation, wager and loss limits, the 24-hour wait
// on raising a limit, breaks and self-exclusion, and the reminder setting.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, expectLedgerConsistent } from './helpers';
import type { Harness, TestClient } from './helpers';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.dispose();
});

/** dice test engine: params.mult is the payout multiplier. */
const play = (p: TestClient, amount: number, mult = 0) => {
  h.clock.now += 1000; // stay under the per-account request limit
  return p.post('/api/games/dice/start', { amount, params: { mult } });
};
const limits = async (p: TestClient) => (await p.get('/api/limits')).body.limits;

describe('18+ confirmation', () => {
  it('is needed before the first round, once per account', async () => {
    const p = h.client();
    const a = await p.boot({ adult: false });
    expect(a.play).toEqual({ adult: false, reminderMinutes: 60, pause: null });
    const r = await play(p, 1);
    expect(r.status).toBe(403);
    expect(r.body.error).toEqual({ code: 'AGE_REQUIRED', message: '開始玩之前，請先確認你已年滿 18 歲。' });
    expect((await p.get('/api/me')).body.account.balance).toBe(100);
    expect((await p.post('/api/limits/adult')).body.limits.adult).toBe(true);
    expect((await play(p, 1)).status).toBe(200);
    expect((await p.get('/api/me')).body.account.play.adult).toBe(true);
  });
});

describe('limits', () => {
  it('a daily wager limit refuses stakes past it and frees up as the 24 hours roll on', async () => {
    const p = h.client();
    const acct = await p.boot();
    expect((await p.post('/api/limits', { wagerDay: 5 })).body.limits.limits).toEqual({ wagerDay: 5, wagerWeek: null, lossDay: null, lossWeek: null });
    expect((await play(p, 3, 2)).status).toBe(200);
    const over = await play(p, 3);
    expect(over.status).toBe(403);
    expect(over.body).toMatchObject({ limit: 'wagerDay', left: 2, error: { code: 'PLAY_LIMIT', message: '這一局會超過你設定的每日下注上限，24 小時內還能下 2.00 USDT。' } });
    expect((await play(p, 2)).status).toBe(200);
    const none = await play(p, 0.1);
    expect(none.body).toMatchObject({ left: 0, error: { message: '你已達到每日下注上限，24 小時內不能再下注。' } });
    expect((await limits(p)).used).toMatchObject({ wagerDay: 5, wagerWeek: 5 });
    h.clock.now += DAY;
    expect((await play(p, 3)).status).toBe(200);
    await expectLedgerConsistent(h.db, acct.id);
  });

  it('a loss limit counts stake minus payout, so wins make room again', async () => {
    const p = h.client();
    await p.boot();
    await p.post('/api/limits', { lossDay: 4 });
    expect((await play(p, 3, 0)).status).toBe(200); // lost 3
    const r = await play(p, 2, 0);
    expect(r.body).toMatchObject({ limit: 'lossDay', left: 1, error: { code: 'PLAY_LIMIT' } });
    expect((await play(p, 1, 5)).status).toBe(200); // staked 1, paid 5: loss now -1
    expect((await limits(p)).used.lossDay).toBe(-1);
    expect((await play(p, 4, 0)).status).toBe(200); // at risk from here: 0 + 4 ≤ 4; loss now 3
    expect((await play(p, 1.01, 0)).body).toMatchObject({ limit: 'lossDay', left: 1, error: { code: 'PLAY_LIMIT' } });
    expect((await play(p, 1, 0)).status).toBe(200);
    expect((await play(p, 0.1, 0)).body).toMatchObject({ left: 0, error: { message: '你已達到每日虧損上限，24 小時內不能再下注。' } });
  });

  it('weekly limits look back 7 days', async () => {
    const p = h.client();
    await p.boot();
    await p.post('/api/limits', { wagerWeek: 10 });
    expect((await play(p, 6)).status).toBe(200);
    h.clock.now += 3 * DAY;
    expect((await play(p, 5)).body).toMatchObject({ limit: 'wagerWeek', left: 4 });
    h.clock.now += 4 * DAY;
    expect((await play(p, 5)).status).toBe(200);
  });

  it('lower limits apply at once; higher or removed ones wait 24 hours', async () => {
    const p = h.client();
    await p.boot();
    await p.post('/api/limits', { wagerDay: 5 });
    let l = (await p.post('/api/limits', { wagerDay: 50 })).body.limits;
    expect(l.limits.wagerDay).toBe(5);
    expect(l.pending).toEqual({ limits: { wagerDay: 50 }, at: h.clock.now + DAY });
    // Removing waits too; a later change restarts the wait.
    h.clock.now += 12 * HOUR;
    l = (await p.post('/api/limits', { wagerDay: null, lossWeek: 20 })).body.limits;
    expect(l.limits).toMatchObject({ wagerDay: 5, lossWeek: 20 });
    expect(l.pending).toEqual({ limits: { wagerDay: null }, at: h.clock.now + DAY });
    h.clock.now += DAY - 1;
    expect((await limits(p)).limits.wagerDay).toBe(5);
    h.clock.now += 1;
    l = await limits(p);
    expect(l.limits.wagerDay).toBeNull();
    expect(l.pending).toBeNull();
    // A lower value cancels that limit's pending raise.
    await p.post('/api/limits', { lossDay: 3 });
    await p.post('/api/limits', { lossDay: 30 });
    l = (await p.post('/api/limits', { lossDay: 2 })).body.limits;
    expect(l.limits.lossDay).toBe(2);
    expect(l.pending).toBeNull();
  });

  it('a double or split counts as a new stake; finishing the round never is refused', async () => {
    const p = h.client();
    await p.boot();
    await p.post('/api/limits', { wagerDay: 15 });
    const s = await p.post('/api/games/blackjack/start', { amount: 10, params: {} });
    expect(s.status).toBe(200);
    const d = await p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'double' } });
    expect(d.status).toBe(403);
    expect(d.body).toMatchObject({ limit: 'wagerDay', left: 5 });
    const st = await p.post(`/api/plays/${s.body.play.id}/act`, { action: { type: 'stand' } });
    expect(st.status).toBe(200);
    expect(st.body.done).toBe(true);
  });

  it('concurrent starts in different games cannot pass a limit together', async () => {
    const p = h.client();
    await p.boot();
    await p.post('/api/limits', { wagerDay: 5 });
    h.clock.now += 10_000;
    const [a, b] = await Promise.all([
      p.post('/api/games/dice/start', { amount: 4, params: { mult: 0 } }),
      p.post('/api/games/flip/start', { amount: 4, params: { pick: 0 } }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 403]);
    expect((await limits(p)).used.wagerDay).toBe(4);
  });

  it('validates amounts and the reminder interval', async () => {
    const p = h.client();
    await p.boot();
    for (const body of [{ wagerDay: 0 }, { wagerDay: 0.05 }, { lossWeek: 1.234 }, { lossDay: '5' }, { wagerWeek: 10_000_000.01 }, { reminderMinutes: 7 }]) {
      const r = await p.post('/api/limits', body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    expect((await p.post('/api/limits', { reminderMinutes: 30 })).body.limits.reminderMinutes).toBe(30);
    expect((await p.post('/api/limits', { reminderMinutes: 0 })).body.limits.reminderMinutes).toBe(0);
    expect((await p.get('/api/me')).body.account.play.reminderMinutes).toBe(0);
  });
});

describe('breaks and self-exclusion', () => {
  it('a break stops new rounds until it ends; it can be made longer but not shorter', async () => {
    const p = h.client();
    await p.boot();
    const won = await play(p, 2, 3);
    const t0 = h.clock.now;
    const l = (await p.post('/api/limits/pause', { kind: 'break', period: '7d' })).body.limits;
    expect(l.pause).toEqual({ kind: 'break', until: t0 + 7 * DAY, forever: false });
    const r = await play(p, 1);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ pause: { kind: 'break', until: t0 + 7 * DAY }, error: { code: 'SELF_PAUSED', message: '你設定的暫停還沒結束，這段時間不能開新局。' } });
    // Shorter: ignored.
    expect((await p.post('/api/limits/pause', { kind: 'break', period: '24h' })).body.limits.pause.until).toBe(t0 + 7 * DAY);
    // Selling cards back and seeing the account still work.
    expect((await p.post('/api/cards/sell', { ids: [won.body.card.id] })).body.sold).toBe(1);
    expect((await p.get('/api/me')).body.account.play.pause.kind).toBe('break');
    h.clock.now = t0 + 7 * DAY;
    expect((await play(p, 1)).status).toBe(200);
    expect((await p.get('/api/me')).body.account.play.pause).toBeNull();
  });

  it('self-exclusion for good never ends, and a break cannot replace it', async () => {
    const p = h.client();
    await p.boot();
    const l = (await p.post('/api/limits/pause', { kind: 'exclude', period: 'forever' })).body.limits;
    expect(l.pause).toMatchObject({ kind: 'exclude', forever: true });
    expect((await p.post('/api/limits/pause', { kind: 'break', period: '30d' })).body.limits.pause).toMatchObject({ kind: 'exclude', forever: true });
    h.clock.now += 150 * DAY; // (sessions last 180 days)
    const r = await play(p, 1);
    expect(r.body.error).toEqual({ code: 'SELF_PAUSED', message: '你已選擇自我排除，這段時間不能開新局。' });
    // Lowering limits still works; nothing about the exclusion changes.
    expect((await p.post('/api/limits', { wagerDay: 1 })).status).toBe(200);
  });

  it('rejects unknown kinds and periods', async () => {
    const p = h.client();
    await p.boot();
    for (const body of [{}, { kind: 'break', period: '6m' }, { kind: 'exclude', period: '24h' }, { kind: 'nap', period: '24h' }, { kind: 'break', period: 24 }]) {
      expect((await p.post('/api/limits/pause', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await limits(p)).pause).toBeNull();
  });
});
