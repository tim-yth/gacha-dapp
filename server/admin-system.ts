// Operator dashboard: on-chain proof status, responsible-play numbers and the audit log
// (GET /api/admin/system).
import type { AdminAnchorRow, AdminAuditRow, AdminSystemResponse } from '../shared/admin-types';
import { ANCHOR_CHAINS, anchorTxUrl } from '../shared/anchor';
import { anchorSettings, intervalMinutes } from './anchor/config';
import type { C } from './env';
import { fail } from './errors';
import { stateOf } from './limits';
import { parseJson } from './util';

const AUDIT_PAGE = 50;
/** Rows with a limit, a pause or a pending change looked at for the responsible-play numbers. */
const LIMIT_ROWS_MAX = 10_000;

type LimitsRow = NonNullable<Parameters<typeof stateOf>[0]>;

export async function adminSystem(c: C): Promise<AdminSystemResponse> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const cursorRaw = c.req.query('auditCursor');
  const cursor = cursorRaw ? Number(cursorRaw) : null;
  if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 0)) fail(400, 'BAD_INPUT', '頁碼不正確。');
  const settings = anchorSettings(c.env);
  const [anchors, waiting, adults, limitRows, audit] = await db.batch([
    db.prepare(
      `SELECT id, chain_id, count, status, reason, tx_hash, created_at, done_at FROM anchors ORDER BY created_at DESC, id DESC LIMIT 10`,
    ),
    db.prepare(
      `SELECT (SELECT COUNT(*) FROM seeds WHERE anchor_id IS NULL) AS seeds,
         (SELECT COUNT(*) FROM plays WHERE status = 'settled' AND anchor_id IS NULL) AS rounds,
         (SELECT MIN(settled_at) FROM plays WHERE status = 'settled' AND anchor_id IS NULL) AS oldestRound,
         (SELECT MIN(created_at) FROM seeds WHERE anchor_id IS NULL) AS oldestSeed`,
    ),
    db.prepare(`SELECT COUNT(*) AS n FROM play_limits WHERE adult_at IS NOT NULL`),
    db
      .prepare(
        `SELECT * FROM play_limits
         WHERE wager_day_cents IS NOT NULL OR wager_week_cents IS NOT NULL OR loss_day_cents IS NOT NULL OR loss_week_cents IS NOT NULL
           OR pending_json IS NOT NULL OR paused_until > ? LIMIT ${LIMIT_ROWS_MAX}`,
      )
      .bind(now),
    db
      .prepare(`SELECT id, actor, action, detail_json, ip, created_at FROM audit_logs ${cursor !== null ? 'WHERE id < ?' : ''} ORDER BY id DESC LIMIT ?`)
      .bind(...(cursor !== null ? [cursor] : []), AUDIT_PAGE + 1),
  ]);

  const recent: AdminAnchorRow[] = (
    anchors.results as { id: string; chain_id: number; count: number; status: AdminAnchorRow['status']; reason: string | null; tx_hash: string; created_at: number; done_at: number | null }[]
  ).map((a) => ({
    id: a.id,
    count: a.count,
    status: a.status,
    reason: a.reason,
    txHash: a.tx_hash,
    txUrl: anchorTxUrl(a.chain_id, a.tx_hash),
    createdAt: a.created_at,
    doneAt: a.done_at,
  }));
  const w = waiting.results[0] as { seeds: number; rounds: number; oldestRound: number | null; oldestSeed: number | null };
  const oldest = [w.oldestRound, w.oldestSeed].filter((x): x is number => x !== null);

  const responsible = { adults: (adults.results[0] as { n: number }).n, withLimits: 0, onBreak: 0, excluded: 0, excludedForever: 0, pendingChanges: 0 };
  for (const row of limitRows.results as LimitsRow[]) {
    const s = stateOf(row, now);
    if (Object.values(s.limits).some((v) => v !== null)) responsible.withLimits++;
    if (s.pending) responsible.pendingChanges++;
    if (s.pause?.kind === 'break') responsible.onBreak++;
    if (s.pause?.kind === 'exclude') {
      responsible.excluded++;
      if (s.pause.forever) responsible.excludedForever++;
    }
  }

  const auditRows = audit.results as { id: number; actor: string; action: string; detail_json: string | null; ip: string | null; created_at: number }[];
  const page: AdminAuditRow[] = auditRows.slice(0, AUDIT_PAGE).map((r) => ({
    id: r.id,
    actor: r.actor,
    action: r.action,
    detail: parseJson(r.detail_json, r.detail_json),
    ip: r.ip,
    createdAt: r.created_at,
  }));

  const chain = settings ? ANCHOR_CHAINS[settings.chainId] : null;
  return {
    ok: true,
    generatedAt: now,
    anchor: {
      on: settings !== null,
      chainName: settings?.chainName ?? null,
      intervalMinutes: settings ? intervalMinutes(settings) : null,
      contract: settings?.contract ?? null,
      contractUrl: settings && chain ? `${chain.explorer}/address/${settings.contract}` : null,
      waiting: { seeds: w.seeds, rounds: w.rounds, oldestAt: oldest.length ? Math.min(...oldest) : null },
      recent,
    },
    responsible,
    audit: page,
    auditNextCursor: auditRows.length > AUDIT_PAGE ? page[page.length - 1].id : null,
  };
}
