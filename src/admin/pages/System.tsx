// 系統: on-chain proof of rounds, responsible-play numbers, and the log of operator actions.
import { useState } from 'react';
import type { AdminAuditRow, AdminSystemResponse } from '../../../shared/admin-types';
import { Button } from '../../ui';
import { usePolled } from '../api';
import { ANCHOR_STATUS, fmtAgo, fmtDateTime, fmtInt, shortAddr } from '../format';
import { Card, Chip, ExtLink, Loading, Note, PageHead, Tile, useNow } from '../ui';

function anchorTone(s: string): 'good' | 'bad' | 'tint' {
  return s === 'done' ? 'good' : s === 'failed' ? 'bad' : 'tint';
}

const ACTOR: Record<string, string> = { admin: '後台', telegram: 'Telegram' };

function auditText(a: AdminAuditRow): string {
  const d = (a.detail ?? {}) as Record<string, unknown>;
  switch (a.action) {
    case 'pause':
      return d.after ? '暫停全站開局' : '恢復開局';
    case 'withdrawal_approve':
      return `核准提領 ${String(d.withdrawal ?? '')}`;
    case 'withdrawal_reject':
      return `拒絕提領 ${String(d.withdrawal ?? '')}${d.reason ? `（${String(d.reason)}）` : ''}`;
    default:
      return `${a.action} ${a.detail ? JSON.stringify(a.detail) : ''}`;
  }
}

export default function System() {
  const now = useNow();
  const [cursor, setCursor] = useState<number | null>(null);
  const p = usePolled<AdminSystemResponse>(`/admin/system${cursor ? `?auditCursor=${cursor}` : ''}`);
  const d = p.data;
  const a = d?.anchor;
  const waitingTotal = a ? a.waiting.rounds + a.waiting.seeds : 0;
  const late = a && a.on && a.intervalMinutes && a.waiting.oldestAt ? now - a.waiting.oldestAt > a.intervalMinutes * 2.5 * 60_000 : false;
  const failed = a?.recent.filter((r) => r.status === 'failed').length ?? 0;
  return (
    <div>
      <PageHead title="系統" polled={p} />
      <Loading polled={p} />
      {d && a ? (
        <div className="adm-stack">
          <Card
            title="每局上鏈存證"
            sub={a.on ? `${a.chainName} · 每 ${a.intervalMinutes} 分鐘一批` : '目前沒有開啟'}
            tools={<Chip tone={a.on ? (late || failed ? 'warn' : 'good') : undefined}>{a.on ? (late ? '延遲中' : failed ? '有失敗' : '正常') : '關閉'}</Chip>}
          >
            {late ? (
              <div style={{ marginBottom: 12 }}>
                <Note tone="warn">最舊一筆已經等了 {fmtAgo(a.waiting.oldestAt, now).replace('前', '')}，超過平常的間隔，請看上鏈錢包的手續費（BNB）夠不夠。</Note>
              </div>
            ) : null}
            <div className="adm-grid" style={{ marginBottom: 14 }}>
              <Tile label="等待上鏈的局" value={fmtInt(a.waiting.rounds)} unit="局" />
              <Tile label="等待上鏈的種子" value={fmtInt(a.waiting.seeds)} unit="組" />
              <Tile label="最舊一筆" value={waitingTotal ? fmtAgo(a.waiting.oldestAt, now) : '沒有'} note={waitingTotal ? fmtDateTime(a.waiting.oldestAt) : '全部都上鏈了'} />
            </div>
            {a.contract ? (
              <p className="small t2" style={{ marginBottom: 10 }}>
                存證合約 <ExtLink href={a.contractUrl}><span className="mono">{shortAddr(a.contract)}</span></ExtLink>
              </p>
            ) : null}
            {a.recent.length ? (
              <div className="adm-rows" style={{ background: 'transparent' }}>
                {a.recent.map((r) => (
                  <div key={r.id} className="adm-row">
                    <div className="adm-row-main">
                      <div className="adm-row-title">
                        {fmtInt(r.count)} 筆 <Chip tone={anchorTone(r.status)}>{ANCHOR_STATUS[r.status] ?? r.status}</Chip>
                      </div>
                      <div className="adm-row-sub" style={{ whiteSpace: 'normal' }}>
                        {fmtDateTime(r.createdAt)}
                        {r.reason ? ` · ${r.reason}` : ''}
                      </div>
                    </div>
                    <ExtLink href={r.txUrl}>
                      <span className="small">查看交易</span>
                    </ExtLink>
                  </div>
                ))}
              </div>
            ) : (
              <div className="adm-empty">{a.on ? '還沒有送出任何一批' : '開啟後，這裡會列出最近 10 批'}</div>
            )}
          </Card>

          <Card title="負責任博弈" sub="玩家自己設定的限制與暫停">
            <div className="adm-grid" data-cols="4">
              <Tile label="確認滿 18 歲" value={fmtInt(d.responsible.adults)} unit="人" />
              <Tile label="設了上限" value={fmtInt(d.responsible.withLimits)} unit="人" note={d.responsible.pendingChanges ? `${fmtInt(d.responsible.pendingChanges)} 人的放寬還在等 24 小時` : '下注或虧損上限'} />
              <Tile label="暫停中" value={fmtInt(d.responsible.onBreak)} unit="人" />
              <Tile label="自我排除中" value={fmtInt(d.responsible.excluded)} unit="人" note={d.responsible.excludedForever ? `其中 ${fmtInt(d.responsible.excludedForever)} 人是永久` : undefined} />
            </div>
          </Card>

          <Card title="操作紀錄" sub="後台與 Telegram 做過的決定">
            {d.audit.length === 0 ? (
              <div className="adm-empty">還沒有紀錄</div>
            ) : (
              <div className="adm-rows" style={{ background: 'transparent' }}>
                {d.audit.map((r) => (
                  <div key={r.id} className="adm-row">
                    <div className="adm-row-main">
                      <div className="adm-row-title" style={{ whiteSpace: 'normal' }}>{auditText(r)}</div>
                      <div className="adm-row-sub">
                        {fmtDateTime(r.createdAt)} · {ACTOR[r.actor] ?? r.actor}
                        {r.ip ? ` · ${r.ip}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {cursor || d.auditNextCursor ? (
              <div className="adm-more" style={{ gap: 10 }}>
                {cursor ? (
                  <Button tone="gray" size="small" onClick={() => setCursor(null)}>
                    回到最新
                  </Button>
                ) : null}
                {d.auditNextCursor ? (
                  <Button tone="gray" size="small" onClick={() => setCursor(d.auditNextCursor)}>
                    更早的
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
